# Admin Password Change via Emailed OTP

## Summary

Two loopback-only endpoints in the user module (port 8082), called with `curl` on the server:

1. `POST /api/v1/user/admin/internal/passChangeRequest` -> generates a 6-digit code, emails it, returns `{ status, message, ticketReset, expiresInSeconds: 60, recipient }`.
2. `POST /api/v1/user/admin/internal/resetPassword` -> `{ userName, ticketReset, otp, newPassword, confirmPassword }` -> writes the password.

Dropped from the previous design: `TotpVerifier`, the Base32 secret, all Microsoft Authenticator setup, the RFC 6238 vectors. Kept: the loopback guards, the gateway `denyAll`, the 60-second single-use ticket with three strikes, the admin-role restriction, plaintext passwords over loopback, the adapter DTOs.

Split-secret property worth keeping: the mailbox receives only the **code**, the curl response only the **ticket**. Neither channel alone can reset anything.

The mail piece is built as a **reusable layer inside the user module**, not as a one-feature sender: transport (`MailSenderService`), wording (`MailTemplates`) and feature policy (TTL, cooldown, hashing) are separate, so the next email feature in this module adds one template method instead of a new sender, new reactive footgun and new config block. Each send carries its own Reply-To while From stays the authenticated SMTP identity.

## Availability verdict (verified in-repo)

- Capability exists and is proven in `publiclink-app`: `spring-boot-starter-mail` at `publiclink-app/pom.xml:159`, `BackupOtpService.generateOtp()/verifyOtp()` (SecureRandom 6 digits, TTL, `SimpleMailMessage`, single-use status), `PasswordLinkListener.deliver()` for the From pattern. The user module has none of this yet.
- Delivery is currently **credential-dark**: `MAIL_USERNAME=`/`MAIL_PASSWORD=` are empty in `deploy/publiclink.env.example:147-148` and absent from `deploy/windows/qa-env.bat.example`; both existing senders catch and only log failures, so nothing has ever surfaced an SMTP error.
- `From` must equal the authenticated SMTP identity, so `jadenguyen916@gmail.com` as sender requires Gmail SMTP (`smtp.gmail.com:587`, STARTTLS, App Password with 2-Step Verification enabled). Reusing `smtp.protonmail.ch` would force the From to be a Proton address.
- The server needs outbound TCP 587. Pre-flight step P1 below proves credentials and egress before any code is trusted.
- Confirm the exact sender spelling: `jadenguyen916@gmail.com` (this request) versus `nguyenjade916@gmail.com` (the earlier Microsoft account and the current QA `backup.otp.recipient` default).

### P1. Pre-flight, run on the server before wiring anything in

```bash
python3 - <<'PY'
import smtplib
from email.message import EmailMessage
m = EmailMessage()
m["From"] = "jadenguyen916@gmail.com"          # must equal MAIL_USERNAME
m["To"]   = "jelly1512@proton.me"
m["Subject"] = "[PublicLink] SMTP pre-flight"
m.set_content("If this arrived, Gmail SMTP + egress 587 work.")
with smtplib.SMTP("smtp.gmail.com", 587, timeout=20) as s:
    s.starttls()
    s.login("jadenguyen916@gmail.com", "<16-char app password>")
    s.send_message(m)
print("sent")
PY
```
A timeout means egress 587 is blocked; `535-5.7.8` means the app password is wrong or 2-Step Verification is off; `550-5.7.1` means the From does not match the authenticated account. Do not proceed until this lands in the inbox, and note how many seconds it took - that decides whether the 60-second TTL is workable.

## New files - user module: the reusable mail layer

Three layers, so transport is written once and features only add wording. Nothing here knows about admin password changes except `MailTemplates.adminOtp`.

**`user/src/main/java/com/qrpublic/apartment/user/mail/MailMessageRequest.java`**
- Immutable value object (Lombok `@Value` / `@Builder`, the style `data-backup` uses): `to, subject, text, replyTo`. `replyTo` is nullable - a feature that wants replies elsewhere sets it, everything else inherits the account identity. Deliberately no cc/bcc/attachments: nothing in this repo needs them, and an unused field is how `PictureDTO.link` became dead weight.

**`user/src/main/java/com/qrpublic/apartment/user/mail/MailSendResult.java`** (enum)
- `SENT, NOT_CONFIGURED, AUTH_FAILED, UNREACHABLE, RELAY_DENIED, TIMEOUT, FAILED`. This is the contract `BackupOtpService` is missing: it returns a session id even after `mailSender.send()` threw, so its caller waits for a code nobody received. A feature decides from the enum whether to fail the request, retry, or degrade.

**`user/src/main/java/com/qrpublic/apartment/user/mail/MailSenderService.java`** (`@Component`, transport only)
- `@Autowired(required = false) JavaMailSender mailSender` - `MailSenderAutoConfiguration` creates the bean only when `spring.mail.host` resolves, so the field must tolerate absence and report `NOT_CONFIGURED` rather than failing the context.
- `@Value("${mail.from:${MAIL_USERNAME:}}")` for From, `${MAIL_PASSWORD:}` for the configured check, `${mail.reply-to:}` for the module-wide default Reply-To used when a request leaves it null.
- `boolean isConfigured()` - sender bean present and From plus password non-blank.
- `MailSendResult sendBlocking(MailMessageRequest request)` - builds a `SimpleMailMessage` (From, To, subject, text, Reply-To) and maps exceptions instead of swallowing them: `MailAuthenticationException` -> `AUTH_FAILED`, `UnknownHostException`/`ConnectException` -> `UNREACHABLE`, `MailSendException` containing a `550`/`553`/relay text -> `RELAY_DENIED`, `RuntimeException` whose cause is `SocketTimeoutException` -> `TIMEOUT`, anything else -> `FAILED` (message logged once, never the body). Returns `SENT` on success.
- `Mono<MailSendResult> send(MailMessageRequest request)` - `Mono.fromCallable(() -> sendBlocking(request)).subscribeOn(Schedulers.boundedElastic())`, because JavaMail is blocking and this module is WebFlux. Wrapping it once here is the reason a future feature cannot get threading wrong.
- `static String mask(String address)` - keeps the first two characters of the local part and the domain (`je**********@proton.me`). Every log line and every response body uses it; a raw address never reaches `log.info`.
- Knows no feature: no subject text, no recipient property, no TTL.

**`user/src/main/java/com/qrpublic/apartment/user/mail/MailTemplates.java`** (`@Component`, the only place mail copy lives)
- `MailMessageRequest adminOtp(String userName, String otp, int ttlSeconds, String recipient, String replyTo)` - subject `[PublicLink] Admin password change code`, body with the code, the target username, "Valid for N seconds", and "If you did not request this, ignore it and check who can reach this server." The ticket UUID is intentionally absent from the email.
- Method per future feature, so wording stays reviewable in one file and a feature never inlines message text again.

## New files - user module: the admin password-change policy

**`user/src/main/java/com/qrpublic/apartment/user/service/AdminPassChangeTicketStore.java`** (`@Component`)
- `ConcurrentHashMap<String, Ticket>`; `Ticket { String userName; String otpSha256; long expiresAt; long issuedAt; AtomicInteger otpFailures; }`. Store only the SHA-256 hex of the code so a heap dump or a debug log cannot reveal a live one; compare with `MessageDigest.isEqual`.
- `@Value("${admin.passchange.ticket-ttl-seconds:60}")`, `@Value("${admin.passchange.reissue-cooldown-seconds:10}")`; a `LongSupplier clock = System::currentTimeMillis` field with a package-private setter so TTL is testable without sleeping.
- `Optional<String> findActiveUserName(String userName)` plus `long secondsUntilReissueAllowed(String userName)` - drives the cooldown, so a local script loop cannot turn the endpoint into a mail bomb.
- `void put(String ticket, String userName, String otpSha256)` - purges expired entries and **replaces any outstanding ticket for the same username** (at most one live code per account).
- `boolean matchesOtp(String ticket, String userName, String otp)` - non-destructive peek: present, unexpired, username-bound, hash equal.
- `void recordOtpFailure(String ticket)` - removes the ticket on the 3rd failure.
- `boolean consume(String ticket, String userName)` - `map.remove(ticket)` then re-check expiry/binding: single-use and race-safe.

### Reuse contract for the next feature in this module

Adding, say, a buyer invite or a security alert email is three steps and no new infrastructure:
1. one method in `MailTemplates` returning a `MailMessageRequest` (subject + body + recipient + optional Reply-To);
2. the feature calls `mailSenderService.send(request)` (or `sendBlocking` when it already runs on `boundedElastic`) and branches on `MailSendResult`;
3. feature-specific policy keys (recipient, TTL, cooldown) are declared under the feature's own prefix in `application.properties`, never inside the transport.

Not touched by this change: publiclink-app's `BackupOtpService` and `PasswordLinkListener` keep working as they are. Migrating them onto this layer is a separate, later task, and doing it now would mean rewriting a Rabbit-driven async path that other flows depend on. The one thing worth carrying back to them when that task happens is the `MailSendResult` contract, so a failed send stops reporting success.

## New files - adapter module (HTTP contract, beside `SuperAdminRegisterRequest`)

- `adapter/user/request/SuperAdminPassChangeRequest` - `@NotBlank userName`.
- `adapter/user/request/SuperAdminResetPasswordRequest` - `@NotBlank userName, ticketReset, otp, newPassword, confirmPassword`.
- `adapter/user/response/SuperAdminPassChangeResponse` - `userName, status, message, ticketReset, expiresInSeconds, recipient` (masked).
- `adapter/user/response/SuperAdminResetPasswordResponse` - `userName, changed, message`.
- The service returns these adapter types through `Result<T>` directly; no parallel service-level duplicates, since there is no transformation and no second caller.

## Modified files - user module

**`user/pom.xml`** - add, with no version (managed by the Boot 3.5.0 parent):
```xml
<!-- Spring Mail (shared mail layer for user-module features) -->
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-mail</artifactId>
</dependency>
```
`UserApplication` has no autoconfigure exclusions, so `MailSenderAutoConfiguration` applies as soon as `spring.mail.host` resolves. Note that `adapter` is deliberately dependency-thin (`lombok`, `jakarta.validation-api`, `spring-context`, `slf4j-api`) and only `UserApplication` component-scans `com.qrpublic.apartment.adapter`, so the mail layer is **not** placed there - that would push `spring-boot-starter-mail` and its autoconfiguration onto apiGateway, chat, comment and news for no benefit.

**`user/src/main/java/com/qrpublic/apartment/user/service/UserService.java`**
```java
Mono<Result<SuperAdminPassChangeResponse>> requestAdminPasswordChange(String userName);
Mono<Result<SuperAdminResetPasswordResponse>> resetAdminPassword(SuperAdminResetPasswordRequest request);
```

**`user/src/main/java/com/qrpublic/apartment/user/service/UserServiceImpl.java`**
- New collaborators: `@Autowired MailSenderService mailSenderService`, `@Autowired MailTemplates mailTemplates`, `@Autowired AdminPassChangeTicketStore ticketStore`, `@Value("${admin.passchange.mail.recipient}") String otpRecipient`, `@Value("${admin.passchange.mail.reply-to:}") String otpReplyTo`, `@Value("${admin.passchange.allowed-roles:Admin,Badminton_Admin}") String allowedRolesCsv`. Recipient and Reply-To are **feature policy**, so they live here and not in the transport. Reuse the existing `SecureRandom` pattern from `generateFirstPassword` for the code: `String.format("%06d", secureRandom.nextInt(1_000_000))`.
- `requestAdminPasswordChange` = `Mono.fromCallable(() -> doRequestAdminPasswordChange(userName)).subscribeOn(Schedulers.boundedElastic())`. Nothing is written to the DB, but the read **must** be wrapped in `transactionTemplate.execute(status -> userEntityRepository.findByUsername(userName))`: that shared finder is declared `@Lock(PESSIMISTIC_WRITE)` and Hibernate rejects a pessimistic lock outside a transaction with `TransactionRequiredException: Query requires transaction be in progress` (observed as a 500 in production). Scope the transaction to that single read so the blocking SMTP send happens outside it and a 10-second provider timeout never holds the user row. `boundedElastic` is mandatory because the SMTP send blocks. Order of checks:
  1. blank username -> 400
  2. `!mailSenderService.isConfigured()` or blank `otpRecipient` -> 503 "Admin password change is not configured: SMTP credentials or the OTP recipient are missing."
  3. `userEntityRepository.findByUsername` empty -> 404; role not allowed -> 403. Both before any mail is sent, so a typo does not dispatch an email.
  4. cooldown active -> 429 "Wait N seconds before requesting another code."
  5. generate ticket UUID + 6-digit code, then `MailSendResult r = mailSenderService.sendBlocking(mailTemplates.adminOtp(userName, code, ttl, otpRecipient, blankToNull(otpReplyTo)))` - the blocking form, since this method already runs on `boundedElastic` and needs the answer inline. Anything other than `SENT` -> **502** with a reason derived from the enum ("The code could not be emailed to <masked>: SMTP credentials were rejected." / "...the server could not reach smtp.gmail.com." / "...the provider refused to relay for this sender.") and **nothing is stored**.
  6. on `SENT`, `ticketStore.put(ticket, userName, sha256(code))`, then respond `status="OTP_SENT"`, `message="A 6-digit code was sent to <masked>. It expires in 60 seconds."`, `ticketReset`, `expiresInSeconds=60`, `recipient=<masked>`.
  7. `log.info("Admin password change code dispatched for [{}] to [{}]", userName, MailSenderService.mask(otpRecipient))` plus the send duration in millis and the result enum - never the code, never the ticket, never a raw address.
- `resetAdminPassword` = `Mono.fromCallable(() -> transactionTemplate.execute(status -> doResetAdminPassword(request))).subscribeOn(boundedElastic())`, like `changeOwnPassword`. Order:
  1. any of the five fields blank -> 400
  2. `otp` not `\d{6}` -> 400 "The code must be 6 digits"
  3. `newPassword.length() < 8` -> 400 (the module's existing minimum, now on the plaintext value)
  4. `!newPassword.equals(confirmPassword)` -> 400 "The two passwords do not match"
  5. ticket unknown, expired or bound to another username -> 401 "Invalid or expired reset ticket. Trigger /passChangeRequest again."
  6. `!ticketStore.matchesOtp(ticketReset, userName, otp)` -> `recordOtpFailure(ticketReset)`, then 403 "The code is not valid." One message for every failure; the ticket survives two misses and dies on the third, after which check 5 fires.
  7. `!ticketStore.consume(ticketReset, userName)` -> 401 (expired or lost a race)
  8. `userEntityRepository.findByUsername` empty -> 404; role not allowed -> 403. This is what keeps the endpoint from being a generic password writer, the hazard `/api/v1/user/changePassword` already has.
  9. `passwordEncoder.matches(newPassword, existing.getPassword())` -> 400 "The new password must differ from the current one"
  10. `existing.setPassword(passwordEncoder.encode(newPassword))`, `existing.setMustChangePassword(false)`, save, `log.info("Admin password changed for user: {} via local OTP flow", userName)`.

**`user/src/main/java/com/qrpublic/apartment/user/controller/SuperAdminController.java`**
- `@PostMapping("/passChangeRequest")` and `@PostMapping("/resetPassword")`, both `@Valid @RequestBody`, returning `Mono<ResponseEntity<Result<...>>>`.
- Add one private helper `<T> ResponseEntity<Result<T>> toResponse(Result<T> result)` holding the `errorCode > 0 ? code : 400` mapping, used by the two new methods; leave the existing two methods untouched.
- Extend the class javadoc with the emailed-OTP flow, the 60-second ticket, and the split-secret property.

**`user/src/main/java/com/qrpublic/apartment/user/filter/InternalOnlyWebFilter.java`**
- Keep the loopback + `X-Real-IP` rule for the whole prefix, and add a stricter rule for the two new paths only: 403 when the request carries `X-Forwarded-For`, `X-Forwarded-Host`, `Via` or `CF-Connecting-IP`. A local curl never sends them while nginx always does, which closes the tunnel-mode hole the current javadoc already admits. `registerUser` / `resetChangeTicket` behaviour is unchanged.

**`user/src/main/resources/application.properties`** (explicit `${ENV:default}` placeholders, the style `rsa-private-key.path` already uses)
```properties
# Shared mail layer for this module. Same EnvironmentFile the other services
# use, so /etc/publiclink/publiclink.env needs no new wiring for MAIL_* - the
# systemd unit already points EnvironmentFile at it. Deliberately in the BASE
# file and not application-qa.properties: the user module has no Maven profile
# filtering, and MailSenderAutoConfiguration only creates JavaMailSender when
# spring.mail.host resolves, so a profile-local block would break qa boots.
spring.mail.host=${MAIL_HOST:smtp.gmail.com}
spring.mail.port=${MAIL_PORT:587}
spring.mail.username=${MAIL_USERNAME:}
spring.mail.password=${MAIL_PASSWORD:}
spring.mail.properties.mail.smtp.auth=true
spring.mail.properties.mail.smtp.starttls.enable=true
spring.mail.properties.mail.smtp.starttls.required=true
# Fail fast instead of holding a loopback curl open on an unreachable provider.
spring.mail.properties.mail.smtp.connectiontimeout=5000
spring.mail.properties.mail.smtp.timeout=10000
spring.mail.properties.mail.smtp.writetimeout=10000
# Mail identity for the whole module. From must equal the authenticated SMTP
# account, so it defaults to MAIL_USERNAME; override only for an alias the
# provider actually permits. Reply-To is a module default a feature may override.
mail.from=${MAIL_FROM:${MAIL_USERNAME:}}
mail.reply-to=${MAIL_REPLY_TO:${MAIL_USERNAME:}}

# Admin password change (SuperAdminController) - feature policy, not transport.
admin.passchange.mail.recipient=${ADMIN_PASSCHANGE_OTP_RECIPIENT:jelly1512@proton.me}
admin.passchange.mail.reply-to=${ADMIN_PASSCHANGE_MAIL_REPLY_TO:}
admin.passchange.ticket-ttl-seconds=${ADMIN_PASSCHANGE_TICKET_TTL_SECONDS:60}
admin.passchange.reissue-cooldown-seconds=${ADMIN_PASSCHANGE_REISSUE_COOLDOWN_SECONDS:10}
admin.passchange.allowed-roles=${ADMIN_PASSCHANGE_ALLOWED_ROLES:Admin,Badminton_Admin}
```
Defaults intentionally differ from publiclink-app's `smtp.protonmail.ch`: the From must match the authenticated account, and the requested sender is a Gmail address. `application-qa.properties` needs no change (it only overrides port/address/datasource), and because the block sits in the base file the qa profile inherits it. These values are baked into the jar, so a change means a rebuild plus the usual manual restart.

## Modified file - apiGateway

**`apiGateway/.../gatewayConfig/SecurityConfig.java`**: insert immediately BEFORE `.pathMatchers("/api/v1/user/admin/internal/**").hasAnyAuthority("Admin", "Badminton_Admin")` at line 102, following the `changeOwnPassword` / `passwordStatus` denyAll precedent:
```java
// Local-only admin password change: an operator curl on the server itself.
// Denied here so that not even an Admin JWT can reach it from the internet;
// InternalOnlyWebFilter enforces the same rule on the user service.
.pathMatchers("/api/v1/user/admin/internal/passChangeRequest",
              "/api/v1/user/admin/internal/resetPassword")
.denyAll()
```
Placed after line 102 it would be shadowed, and the generic `/api/v1/user/**` permitAll at line 131 would then expose a public password write.

## Modified files - publiclink-deployment

- `deploy/publiclink.env.example`: rename the `Mail (backup OTP)` block to `Mail (shared)` and document that `MAIL_USERNAME` doubles as the From address, that a Gmail sender needs `MAIL_HOST=smtp.gmail.com` plus an App Password, that Proton needs the Proton address as From, and that `MAIL_FROM`/`MAIL_REPLY_TO` override the module defaults only for an address the provider actually permits. Add `ADMIN_PASSCHANGE_OTP_RECIPIENT=jelly1512@proton.me`, `ADMIN_PASSCHANGE_MAIL_REPLY_TO=` (empty = the account identity), `ADMIN_PASSCHANGE_TICKET_TTL_SECONDS=60` (with a note that 60 s is aggressive for mail delivery and 180 is the safer value if codes arrive late), `ADMIN_PASSCHANGE_REISSUE_COOLDOWN_SECONDS=10`, `ADMIN_PASSCHANGE_ALLOWED_ROLES=Admin,Badminton_Admin`.
- `deploy/windows/qa-env.bat.example`: add the `MAIL_*` block, which is missing entirely today, so QA can exercise the flow at all. Note that QA binds `server.address=0.0.0.0`, so the curl must run on the Windows box itself - from the Mac the filter rejects the LAN address by design.
- `deploy/systemd/publiclink-user.service`: no change needed; it already loads `/etc/publiclink/publiclink.env`, so `MAIL_*` reaches the user service automatically.
- `build-and-deploy.sh`: advisory warnings beside the existing `SELF_SERVICE_ADMIN_USERNAME` check (~line 673) - empty `MAIL_USERNAME`/`MAIL_PASSWORD` means `/passChangeRequest` answers 503, and a non-Gmail `MAIL_HOST` combined with a Gmail `MAIL_USERNAME` means the provider will reject the From. Warnings only; leave `RUNTIME_OK` alone.
- `DEPLOY.md`: the two curl recipes beside the existing `registerUser` line (~821), the operator procedure (request -> read the mailbox -> reset within 60 s), and a troubleshooting row: 503 = SMTP or recipient not configured, 502 = send failed (the result enum names which: credentials rejected, host unreachable, relay denied, timeout), 401 = ticket older than 60 s or already used, 403 = wrong code (three strikes kill the ticket) or non-admin target, 429 = re-requested inside the cooldown. Also state that this endpoint is unrelated to `/publiclink/admin/v1/user/resetPassword`, which invalidates a seller password and mints a setup link, and add one line pointing contributors at `MailSenderService` + `MailTemplates` as the way to send mail from the user module.

## Tests (user module, JUnit 5 + Mockito + AssertJ + ReflectionTestUtils)

- `MailSenderServiceTest` - the transport contract, tested once instead of per feature: mock `JavaMailSender` and capture the `SimpleMailMessage` to assert From, To, subject, text and Reply-To; `MailAuthenticationException` -> `AUTH_FAILED`, `UnknownHostException` -> `UNREACHABLE`, a `MailSendException` carrying `550 ... not permitted to relay` -> `RELAY_DENIED`, a `SocketTimeoutException` cause -> `TIMEOUT`, anything else -> `FAILED`, and **no case may throw out of `sendBlocking`**; `isConfigured()` false when the sender bean, From or password is blank (then `NOT_CONFIGURED`, never a silent success); a null `replyTo` falls back to the module default; `mask()` keeps two characters plus the domain, is stable for short local parts and has no dot-less or single-character input that throws.
- `MailTemplatesTest` - `adminOtp` produces the expected subject, includes the code, the username and the TTL, and excludes the ticket UUID; no template method reaches the network.
- `AdminPassChangeTicketStoreTest` - the stored field is a 64-char hex digest, not the raw code; `matchesOtp` true for the right code and false for a wrong one; third `recordOtpFailure` removes the ticket; clock advanced past TTL fails both `matchesOtp` and `consume`; consume succeeds once and a second consume is false; a different username fails; re-issuing replaces the previous ticket for that username; the cooldown reports the remaining seconds and expires.
- `UserServiceImplAdminPasswordChangeTest` - wired exactly like `UserServiceImplChangeOwnPasswordTest` (construct with the mocked `PlatformTransactionManager`, then `ReflectionTestUtils.setField` for `userEntityRepository`, `passwordEncoder`, `mailSenderService`, `mailTemplates`, `ticketStore`, `otpRecipient`, `allowedRolesCsv`) and calling the protected `doRequestAdminPasswordChange` / `doResetAdminPassword` directly. Cases: request success stores a hashed code and returns a masked recipient; each non-`SENT` result -> 502 with nothing stored; unconfigured mail -> 503; unknown user -> 404 and non-admin role -> 403, both with the mail layer never invoked; second request inside the cooldown -> 429; reset success encodes the password, clears `mustChangePassword` and consumes the ticket once; wrong OTP -> 403 with `verify(userEntityRepository, never()).save(any())`, the ticket not consumed but the failure recorded; expired ticket -> 401; mismatched confirm -> 400; short password -> 400; same-as-current -> 400.

## Verification

```bash
cd /Users/user/eclipse-workspace/publiclink-reseller/VietQrApplication
mvn -B -pl adapter,user -am test    # -am is mandatory: new adapter DTOs, otherwise surefire fails
                                    # test discovery against the stale installed adapter jar
mvn -B -pl apiGateway -am test      # SecurityConfig matcher change
mvn -B -pl adapter,user,apiGateway -am -DskipTests package
```
Then, after the user restarts the user service (restarts are manual here; QA needs `SPRING_PROFILES_ACTIVE=qa`), on the server itself:
```bash
curl -s -X POST http://127.0.0.1:8082/api/v1/user/admin/internal/passChangeRequest \
  -H "Content-Type: application/json" -d '{"userName":"admin"}'
# within 60 s of the email arriving:
curl -s -X POST http://127.0.0.1:8082/api/v1/user/admin/internal/resetPassword \
  -H "Content-Type: application/json" \
  -d '{"userName":"admin","ticketReset":"<uuid>","otp":"123456","newPassword":"Xy!9aaaa","confirmPassword":"Xy!9aaaa"}'
sudo journalctl -u publiclink-user -f    # dispatch line + send duration, no code, no ticket
```
Negatives to prove: replaying the ticket -> 401; three wrong codes -> ticket dead; a second request inside 10 s -> 429; a call from another host or through `https://share-link.top/apiGateway/...` -> 403. Use a throwaway admin account for the success path, since it genuinely rewrites that password.

## Assumptions

- Gmail SMTP with an App Password for `jadenguyen916@gmail.com`, because the requested sender cannot be used through Proton's SMTP. If you would rather not create an App Password, the only change is `MAIL_HOST`/`MAIL_USERNAME` and the From becomes your Proton address - no code difference, since From is read from `spring.mail.username`.
- Recipient `jelly1512@proton.me`, target account supplied in the body as `userName` (matching the sibling endpoints) and restricted to the configured admin roles.
- 60-second TTL kept as instructed, env-overridable, with the send duration logged so the value can be tuned against real delivery times.
- Plaintext `newPassword`/`confirmPassword` over loopback, so no `rsaClient.decrypt` on this path; three independent guards keep it off-box (bind address, InternalOnlyWebFilter with the no-proxy-header rule, gateway denyAll).
- No reuse of publiclink-app's `backup_otp` table: it lives in another schema owned by another service, and a 60-second code needs no persistence.
- The mail layer is reusable **within the user module** and stays there: `adapter` is dependency-thin and only this module scans it, and publiclink-app's existing senders are left untouched rather than migrated onto it in the same change.
- Plain-text `SimpleMailMessage` only. No template engine exists anywhere in this repo (no Thymeleaf, Freemarker or Velocity), so HTML mail would mean a new runtime dependency plus per-feature templates for no benefit to an operator reading a code on a phone.
