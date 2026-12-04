# Spring RBAC + Admin User Management

## Active follow-up: shared browser session

**Status:** investigated; implementation pending approval. The earlier RBAC work below is historical implementation context, not work to repeat. This follow-up does not run the role migration or change account assignments.

### Cause and agreed behavior
- `frontend/frontend-publiclink/src/authStorage.js` deliberately stores credentials in `sessionStorage` and removes legacy shared `localStorage` credentials. A fresh independent tab therefore has no login.
- `src/AuthContext.js` subscribes only to same-tab notifications, deliberately excluding cross-tab storage events. This originally isolated accounts to avoid chat mixing.
- `src/api/index.js` coordinates token refresh only inside one tab. Sharing credentials without changing this would race the gateway's one-use refresh-token rotation.
- **User-confirmed behavior:** one account across all tabs on the same origin/browser profile; new tabs and reloads restore it; logout signs out every tab; switching accounts switches all tabs and discards outgoing account state. Different origins/profiles/private contexts remain separate.
- Keep current server token lifetimes and RBAC semantics. There is currently no automatic 15-minute refresh: refresh is triggered by a 401. Expiry hints must come from token/response expiry, not `LOGIN_TIMEOUT_MS`.

### Shared storage and initialization
**Files:** `src/authStorage.js`, `src/AuthContext.js`, `src/ProtectedRoute.js`, `src/page/LoginPage.js`.
- Replace separate tab-scoped credential keys with one versioned `localStorage` envelope, `publiclink:auth:v1`, containing only schema version, generation, revision, authenticated/signed-out state, username, primary/full roles, token pair, and expiry hints. Never persist passwords, full account DTOs, or authentication tickets.
- Each successful login and logout creates a new generation; refresh advances only the revision. Logout publishes a credential-free tombstone rather than merely deleting the key. Keep full role sets and current role normalization.
- Validate the envelope and wrap every storage operation in error handling. Malformed/unsupported records fail closed. No silent in-memory/per-tab fallback to an apparently shared login when persistence or coordination is unavailable; show a translated explanation and block authenticated operations until storage works.
- Do not import ambiguous legacy credentials from old tabs or browser-global keys. After rollout, reload old tabs and sign in once; subsequent tabs inherit that shared session. Remove only obsolete authentication keys, preserving unrelated preferences.
- Subscribe once to same-tab auth notifications and native `storage` events; re-read on focus, `pageshow`, and becoming visible to recover suspended mobile tabs. Read current storage instead of trusting potentially stale event payloads; do not echo received events back into storage.
- Expose initialization/readiness and the adopted generation in context. Finish coordinator reconciliation before protected-route decisions or authenticated requests. Restore a valid access token immediately; if expired and refresh is available, use the shared refresh path before declaring sign-in required. Preserve allowed in-app return routes and existing RBAC landing precedence.

### Cross-tab refresh coordination and stale-request protection
**Files:** new `src/authCoordinator.js`, existing `src/api/index.js`, `src/authStorage.js`, `src/AuthContext.js`, plus affected asynchronous API callers.
- Use dependency-free IndexedDB short `readwrite` transactions as the cross-tab serialization mechanism, including HTTP QA and mobile browsers; do not rely on secure-context-only Web Locks or a non-atomic localStorage lease.
- Serialize every login/logout/refresh publication through this coordinator. A refresh claim records attempt ID, tab owner, expected generation/revision, and deadline. Commit the claim before starting the HTTP request; never await network work inside a transaction.
- Use a 20-second refresh request timeout and 30-second claim deadline. Waiters subscribe to auth changes and poll every 500 ms only while waiting; reuse a newer published revision instead of consuming the old refresh token again. Keep per-tab promise deduplication as an optimization.
- Finalize under the same transaction scope only if claim ownership and expected generation/revision still match. Write the complete localStorage envelope synchronously before recording completion; localStorage is the publication authority. IndexedDB/localStorage are not jointly atomic: reconcile a completed publication after transaction abort/crash from its generation/revision; otherwise fail closed. No claim of exactly-once server execution.
- Never steal an abandoned/uncertain claim and replay its token: the server may already have consumed it. At the deadline, require sign-in only if that exact generation/revision remains current. A newer session is never cleared. Detect offline state before dispatch where possible and leave credentials unchanged when no request was sent.
- Login attempts capture their starting generation; a late login completion cannot overwrite a logout or another completed login. Every authenticated workflow captures its originating generation. Reject work from an obsolete generation before attaching credentials, after asynchronous boundaries, and before handling responses/errors. Do not let old UI actions silently run with a new account's token while its storage event is pending.
- Stamp all Axios clients with generation, token revision, and retry state. On 401, adopt an already-newer token for the same generation or enter the shared refresh coordinator; retry at most once. Never retry an old account's request as the new account. Ordinary endpoint 403 responses do not refresh or clear authentication.
- Terminal refresh rejection clears only matching current credentials. A network timeout or refresh 5xx has an uncertain rotation outcome: suspend further refresh attempts, retain the error classification, and use the bounded claim recovery above. Do not describe this as bad credentials or promise automatic retry of a possibly consumed token.
- Logout publishes the tombstone promptly, cancels owned requests/streams, and calls the existing logout endpoint with the captured outgoing refresh token using an interceptor-free client. If an in-flight refresh later returns an obsolete replacement, discard it and best-effort revoke that returned refresh token too. Server cleanup failure never restores the client session. Aborting cannot undo an already-accepted server action.

### Narrow gateway corrections
**Base:** `VietQrApplication/apiGateway/src/main/java/com/qrpublic/apartment/apiGateway/`.
- `authentication/AuthenticationController.java`: remove the catch-all empty 401 in `/refresh`; use existing `exception/GlobalExceptionHandler.java` and `ErrorCode` mappings. Preserve successful response shape. Invalid refresh is `401/AUTH_003`, disabled account is `403/AUTH_009`, and refresh infrastructure failure remains `500/AUTH_005` rather than becoming an authentication denial. Frontend handling recognizes these explicit refresh outcomes.
- `authentication/JwtTokenProducer.java`: give every newly issued refresh JWT a random unique `jti` (`.setId(UUID.randomUUID().toString())`). Same-account logins/rotations in the same second must not mint identical tokens that outgoing-session cleanup could revoke. Existing valid tokens without `jti` remain accepted; TTLs and access-token claims stay unchanged.
- Correct the timer claim in the touched refresh-service comment. Keep the existing rotation protocol; no cookie/BFF migration, refresh-token grace period, or Redis session-family redesign in this change. In particular, rotation can consume the old token before a downstream failure, so ambiguous failures require the conservative recovery above.

### Account lifecycle and chat safety
**Boundary:** `src/App.js`, beneath `AuthProvider`, key the subtree containing `ChatNotifier` and the routes/Layout by session generation. Token revision changes must not remount the application or erase drafts.
- `src/util/chatStream.js`: invalidate outstanding stream-ticket attempts on account change/close; check generation and attempt identity after awaits and inside reconnect/message/error callbacks. An old callback must not reopen or close the new account's stream.
- `src/components/ChatNotifier.js` and `src/util/chatUnread.js`: clear timers, toast/unread state and seed requests; scope persisted unread data to the session owner. Admin A to Admin B must restart subscriptions despite unchanged permissions.
- `src/components/ChatWidget.js` and `src/page/AdminChatPage.js`: reset selected conversations, messages, drafts, typing/presence, notices and request refs. Cancel timers and fence start/history/send/close completions. Do not restore the previous account's conversation from `?c=` on a switch.
- `src/components/NotificationBell.js`, `src/components/AccountMenu.js`, and `src/components/AvatarDialog.js`: clear account-bound previews, selection, dialogs and avatar state; reject stale polling, uploads and cache writes. An avatar cache miss clears the previous image.
- `src/util/useChatAttachmentDraft.js`: revoke staged object URLs and clear drafts on unmount. Preserve existing attachment-download cleanup and username-scoped device IDs in `src/util/chatIdentity.js`.
- `src/util/push.js`: serialize outgoing-account unregister and incoming-account registration using captured ownership; fence late permission/subscription continuations. Browser subscription existence alone is not proof of registration for the new account. Failed cleanup blocks rebind, not login. Already queued native push notifications are not guaranteed retractable by this scoped change; do not claim a React reset solves that separate service-worker/server delivery problem.
- Add any session/storage/recovery notices to both locale files under the existing `login` namespace. Follow MUI, mobile safe-area/keyboard, touch-target, and EN/VI parity rules.

### Verification and rollout
- Rewrite `src/authStorage.test.js`'s deliberately per-tab assertions for the new contract while retaining multi-role coverage. Add coordinator, context, interceptor, lifecycle, and gateway regression tests.
- Simulate genuinely independent tabs: new-tab restore, simultaneous 401s producing one refresh, cross-tab logout/switch, full roles preserved, valid return-route restoration, and refresh without remounting/draft loss.
- Cover logout during refresh, A's late errors/responses after B login, delayed login completion, queued old-UI actions, owner-tab loss, deadlines, storage/IndexedDB denial, and crashes around localStorage publication/transaction completion. No stale completion may resurrect or overwrite a session.
- Cover admin-to-admin streams, late stream tickets, unread/notification/avatar isolation, typing timers and attachment cleanup. Verify refresh error status/code mappings and distinct same-second refresh JWTs; legacy JWTs remain usable.
- Run targeted then full CRA tests: `CI=true npm test -- --watchAll=false` (zero skipped); `npx eslint@8 src --ext .js` (zero errors); flatten/diff EN/VI locale keys; `BUILD_PATH=/tmp/pl-build npx cross-env CI=true GENERATE_SOURCEMAP=false react-scripts build`. Capture actual exit status, report strict-CI warning failures honestly, and keep tracked `build/` unchanged.
- Run gateway tests with dependencies from `VietQrApplication`: `mvn -B -pl apiGateway -am test`.
- After implementation, verify two actual browser tabs against a local mocked API, including account switch, logout and simultaneous expiry. Do not use production accounts or writes; record any unverified mobile-browser matrix explicitly.
- No production deployment or database migration as part of implementation. For operator rollout, publish the gateway error-contract/token-uniqueness corrections before the new frontend; reload old frontend tabs and sign in once.

### Scope and security limits
- Sharing applies only to the same scheme, host, port, and browser profile. Shared localStorage also survives browser restarts while server-issued tokens remain usable; it does not create unlimited login validity.
- Tokens remain JavaScript-readable, as they are today in sessionStorage; localStorage adds persistence and is not protection against XSS. HttpOnly-cookie/BFF conversion is a separate architectural change.
- Logout clears every cooperating tab and attempts refresh revocation. Already-issued stateless access tokens remain valid until server expiry; immediate global server-side revocation is not introduced.

## Earlier RBAC plan — historical scope

### Summary

Today authorization is a single string: `user_schema.user_tbl.role` → `FindUserResponse.role` → `ApiUserService` builds **one** authority → gateway `hasAnyAuthority("Admin","Badminton_Admin")` on a few path prefixes. Downstream services receive only `X-User-ID`; `publiclink-app` re-reads the role remotely (`CallerRoleService`) and its `@PreAuthorize` annotations are inert (`@EnableMethodSecurity` is commented out in `app_config/SecurityConfig`).

This plan makes roles a **set** per account, keeps the gateway as the single enforcement point, propagates roles downstream, adds a `WRITER` role that gates news writes, lets Admin open `/news`, and ships an Admin user-management page.

**Confirmed decisions:** multiple simultaneous roles per user, stored in a join table · news authoring gated on `WRITER`/`Admin` · "remove" hard-deletes the identity and keeps the `publiclink-db` business row · initial assignment via an idempotent SQL script. Preserve the current public News feed, details, shares, and device-keyed votes; commenting still requires login.

**Explicit multi-role requirement:** `user01` can hold `["SELLER", "WRITER"]` at the same time. Grant `WRITER` to every existing account holding `SELLER` at the migration cutoff, without replacing `SELLER` or any other role. The Admin user-management page must display and independently manage the entire role set. "WRITE" in the clarification means the canonical `WRITER` role, not a separate authority. This is a plan-only update; no account assignments are applied now.

## Role model

Canonical authorities — **byte-identical to today's stored values**, because the gateway matchers are case-sensitive and many flows write `UserType.SELLER.name()`:

| Authority | Meaning | Grantable from the new UI |
|---|---|---|
| `Admin` | Full workspace admin | yes (guarded) |
| `Badminton_Admin` | Badminton admin | yes |
| `SELLER` | Business actor, seller workspace | yes |
| `BUYER` | Business actor, buyer | yes |
| `WRITER` | **new** — may create/edit/delete news posts | yes |

Rules that remove ambiguity for the implementer:
- **Multiple roles are additive:** granting `WRITER` to `[SELLER]` produces `[SELLER, WRITER]`; revoking `WRITER` returns `[SELLER]`. Neither operation changes unrelated grants, account status, business type, or credentials. There is no single-choice role replacement control.
- **Primary role** stays `user_tbl.role` as a compatibility projection and remains first in returned `roles`; adding a secondary role does not overwrite it. The join table is authoritative after migration, and the primary role must remain a member of the set.
- **All authorization checks** use the full role set, regardless of order. Default workspace routing uses a shared role-set precedence: admin roles → `/adminHome`, otherwise `SELLER` → the existing seller workspace/plan flow, otherwise `BUYER` → `/morePlan`, otherwise `WRITER` → `/news`. A seller with `WRITER` still uses the seller workspace and can also write News.
- Frontend normalization stays lowercase (`normalizeRole`), so `WRITER` → `writer`. Role labels are translated; API authorities remain canonical.
- The initial seller-to-writer grant is a one-time migration, not a permanent implication `SELLER => WRITER`. Admin can later revoke `WRITER` without removing `SELLER`. New sellers created after the cutoff do not automatically receive `WRITER`; Admin can grant it explicitly.

## Backend — `adapter` (shared contracts)

New `com.qrpublic.apartment.adapter.security.Role` enum: `ADMIN("Admin")`, `BADMINTON_ADMIN("Badminton_Admin")`, `SELLER("SELLER")`, `BUYER("BUYER")`, `WRITER("WRITER")`, with `getAuthority()`, `fromAuthority(String)` (case-insensitive, `Optional`), `authoritiesOf(Role...)` → `String[]` for gateway matchers, and `ADMIN_AUTHORITIES` = `{Admin, Badminton_Admin}`.

`FindUserResponse` gains `List<String> roles` (primary first) and `Boolean active`. Both are additive; existing consumers keep reading `role`.

New request/response DTOs under `adapter/.../user/request` and `.../response` for the manage API: `AccountListRequest` (`page`, `size`, `username`, `name`, `role`, `active`, `usernames`), `AccountDTO` (`userId`, `username`, `fullName`, `primaryRole`, `roles`, `active`, `mustChangePassword`, `createdAt`), `AccountPageResponse` (`total`, `listAccount`), `RoleChangeRequest` (`userName`, `role`, `actor`), `AccountStatusRequest` (`userName`, `active`, `actor`), `AccountUpdateRequest` (`userName`, `fullName`, `actor`), `AccountRemoveRequest` (`userName`, `actor`), `AccountRemoveResponse` (`username`, `deleted`, `message`).

> `news-app` deliberately has **no** adapter dependency (see its `pom.xml` comment) — it gets a local constant holder instead of `Role`.

## Backend — `user` module (identity + role storage)

**New entity/repo.** `entity/UserRoleEntity` → `@Table(name = "user_role_tbl")` with a database unique constraint on `(user_id, role)`, fields `Long id` (`@GeneratedValue IDENTITY`), `String userId` (`nullable=false`), `String role` (`nullable=false`, length 64), `String grantedBy` (length 64), `Timestamp createdAt` (`insertable=false, updatable=false`, database default `CURRENT_TIMESTAMP`). **No `@OneToMany` on `UserEntity`** — a separate repository avoids the orphan-collection trap already hit elsewhere in this codebase. `repository/UserRoleRepository`: `findByUserId`, `findByUserIdIn(Collection<String>)`, `existsByUserIdAndRole`, `deleteByUserIdAndRole`, `deleteByUserId`, `countByRoleAndActive(...)` (JPQL join to `UserEntity` for the last-admin guard).

**New `service/AccountRoleService`** — the only place roles are written:
- `rolesOf(userId)` → primary role first, then the remaining `user_role_tbl` rows, de-duplicated.
- `mirrorPrimaryRole(userEntity, grantedBy)` — inserts the initial primary role when provisioning a new account; it never replaces the existing collection or restores a revoked grant. Profile edits and password reset/setup flows preserve all existing grants. Existing-account role changes go through `AccountRoleService`, not a general profile-update DTO.
- `addRole(userName, role, actor)` / `revokeRole(userName, role, actor)` — validate against `Role.fromAuthority` (unknown → 400), then insert/remove only the requested membership transactionally. Duplicate grants and revocation of an already-absent role are successful no-ops; the unique constraint prevents duplicate memberships under concurrent requests. Return the updated complete account/roles so the Admin table and dialog can reconcile their state.
- On revoking the primary role, rewrite `user_tbl.role` to the highest-priority remaining role (`Admin` > `Badminton_Admin` > `SELLER` > `BUYER` > `WRITER`), or refuse when it is the last role. Revoking a secondary role never changes the primary role.
- `setActive(userName, active, actor)` — writes `is_active` only; never touches the password.
- `removeAccount(userName, actor)` — deletes `user_role_tbl` rows, then the `user_tbl` row (existing `deleteUserByUsername` semantics, which cascade `profile_tbl` / `user_auth`).
- Guards, all throwing a business error with an explicit code: **self-guard** (`actor.equals(userName)` → 400 "You cannot change your own roles/status"), **last-active-admin guard** (revoke `Admin` / deactivate / remove the last active `Admin` → 409). Every mutation logs one audit line `actor → target : change`.

**New `controller/UserManageController`** at `@RequestMapping("/api/v1/user/manage")`, all `POST`, all returning `Result<T>` like `UserController.passwordStatus`: `/list`, `/roles/add`, `/roles/revoke`, `/status`, `/update`, `/remove`. `/list` paginates `user_tbl` using a JPQL query with null-tolerant username/name/active/usernames predicates and an `EXISTS` subquery against `user_role_tbl` for the role filter. Filtering by `WRITER` must find `user01` even when its primary role is `SELLER`. Pagination/counts operate on distinct accounts, not role rows. Batch-load every account's full role set with `findByUserIdIn` — one extra query per page, never N+1.

**Existing code touched**
- `UserServiceImpl.mapToFoundUserResponse` → also set `roles` (via `AccountRoleService.rolesOf`) and `active`.
- `doUpdateUser` currently forces `updateIsActive(existingUser, true)`. Change it to preserve the existing flag unless the request carries one — otherwise every profile edit silently reactivates a deactivated account.
- `doDeleteUser` → also delete `user_role_tbl` rows.
- `UserService`/`UserServiceImpl` gain the six manage methods, each wrapped in `transactionTemplate.execute(...)` on `Schedulers.boundedElastic()` exactly like the existing ones.

## Backend — `apiGateway` (enforcement)

1. `constant/FilterConstant`: add `USER_ROLES_HEADER = "X-User-Roles"`.
2. `filter/JwtAuthenticationWebFilter`: strip `X-User-Roles` from the inbound request in the same `headers.remove(...)` block as `X-User-ID` (it is spoofable otherwise), then re-attach it on the forwarded exchange as `String.join(",", roles)`. Add it to the CORS `setExposedHeaders` list in `SecurityConfig`.
3. `service/ApiUserService.buildUserDetails`: one `SimpleGrantedAuthority` per entry of `response.getRoles()`, falling back to `List.of(response.getRole())` when `roles` is null/empty (keeps an older user service working). Add `.disabled(Boolean.FALSE.equals(response.getActive()))` — **`is_active` is not enforced today**, so deactivation currently does nothing at login.
4. `authentication/RefreshTokenService`: `resolveUserContext` prefers `user.getRoles()`, then the single role, then the cached roles; and the refresh is refused with `ErrorCode.AUTHENTICATION_FAILED` when `Boolean.FALSE.equals(user.getActive())`. This is a revocation check at token refresh; the current client refreshes after a 401, not on a 15-minute timer. Already-issued access tokens retain their configured validity (currently 1 h).
5. `gatewayConfig/SecurityConfig` — replace the string literals with `Role` constants and add, **in this order** (Spring evaluates matchers top-down):
   - `/api/v1/user/manage/**` → `denyAll()` — **must precede** the existing `/api/v1/user/**` permit-all; server-to-server only, same fencing as `/api/v1/user/passwordStatus`.
   - Preserve `/news/api/v1/public/**` as permit-all, including the current `/news/api/v1/public/posts/{uuid}/vote` endpoint and device-keyed anonymous voting. Do not reintroduce the old authenticated vote route or place votes behind the writer gate.
   - `/news/api/v1/posts` and `/news/api/v1/posts/**` → `hasAnyAuthority("Admin","WRITER")`; `SELLER` alone is insufficient for authoring after the migration.
   - `/news/api/v1/admin/**` → `Role.ADMIN_AUTHORITIES` (unchanged behaviour).
   - `/api/v1/user/admin/internal/**`, `/publiclink/admin/v1/**` → `Role.ADMIN_AUTHORITIES` (unchanged behaviour, now expressed via the registry).
   - `/news/api/v1/public/**` stays permit-all.

## Backend — `news-app` (WRITER gate, second layer)

New `security/CallerRoles` helper (no adapter dependency): parses `X-User-Roles` into a lowercase `Set<String>`, with `canPost()` = contains `admin` or `writer`. `NewsWriteController.create` and `NewsAdminController.createGuideline` read the header and pass it to `NewsService.create` → `NewsPostDomain.create`, which throws `ApplicationException("You are not allowed to post.", 403)` when `canPost()` is false. Edit/delete stay author-only (the gateway gate already covers the role), and votes are untouched.

## Backend — `publiclink-app` (admin proxy + enrichment)

New `service/AdminUserManageService` following the documented pattern (`publicLinkServiceTemplate.execute` → `Result<T>`) and a new `domain/user/AccountManageDomain` holding the flow logic:
- `listAccounts(...)` — calls `OperatedUserClient.listAccounts`; enriches the page with `UserRepository.findByUserNames(usernames)` (already exists) adding `email`, business `type` and `hasBusinessRow`; when the caller supplied an **email** filter, resolve candidate usernames from `publiclink-db.user` first (new `UserRepository.findUserNamesByEmailContaining`) and pass them as the `usernames` filter — return an empty page without a remote call when nothing matches. Email cannot be filtered inside `user_schema`, and this keeps parity with the current table.
- `addRole` / `revokeRole` / `setActive` / `updateAccount` / `removeAccount` — forward to the user module with `actor = adminUsername`. `updateAccount` also writes `name`/`email` on the local business row when one exists. `removeAccount` deletes **only** the identity and leaves the business row so `fk_request_created_by` and `payment_plan_user.user_id` stay intact.
- Update `CallerRoleService` to check `FindUserResponse.roles` for `Admin`, not just the legacy primary `role`; retain a legacy fallback only when the roles field is absent. After any role change, call a new `CallerRoleService.evict(username)` so the 5-minute admin cache does not serve a stale verdict. Audit other role-based capability checks to ensure secondary grants are honored without using business `type` as the authority source.

`integration/OperatedUserClient` gains the six matching methods (same `WebClient` + `ParameterizedTypeReference<Result<...>>` style, base URL `${user.service.url}/api/v1/user` → add `/manage/...` paths).

`controller/AdminController` gains `POST /admin/v1/userManage/list`, `/roles/add`, `/roles/revoke`, `/status`, `/update`, `/remove`. All inherit the gateway's `/publiclink/admin/v1/**` admin gate; each takes `@RequestHeader(HeaderConstant.USER_ID_HEADER) String adminUsername` as the actor. DTOs live in `user/request` and `user/response` next to `AdminCreateUserRequest`; `AdminAccountResponse` carries `username`, `name`, `email`, `roles`, `primaryRole`, `active`, `mustChangePassword`, `businessType`, `hasBusinessRow`.

`domain/user/AdminUserDomain.parseRole` stays SELLER/BUYER-only — account **creation** still mints a business actor; extra roles are granted afterwards through "Add role". Granting `Admin` from the UI is now possible by design (that is what role management means), protected by the self-guard, the last-active-admin guard and the audit log; this deliberately supersedes the old "admins are provisioned server-side only" invariant.

**Cosmetic, zero runtime change:** delete the three inert `@PreAuthorize` annotations (`AdminService`, `SaleEnvironmentServiceImpl` class + its `permitAll()` method, `SellerServiceImpl`) and their imports, replacing each with a one-line comment naming the gateway rule that actually enforces it. Method security stays disabled — see *Rejected alternatives*.

## Data migration

New `publiclink-deployment/deploy/mysql/assign-rbac-roles.sql` (style matches `create-news-schema.sql` / `split-authen-db-user.sql`: header comment explaining why, run-against note, verification `SELECT`s at the end). Run against `user_schema` **after** the new user service has booted once.

1. Before any data writes, report legacy roles and active flags; abort for unknown roles, duplicate/ambiguous usernames, or a missing `thachnnn` identity. Use a SQL `SIGNAL` in the migration procedure for failed preconditions, not just a diagnostic `SELECT`. Existing inactive accounts remain inactive.
2. Ensure `user_role_tbl` matches the entity mapping (`id BIGINT AUTO_INCREMENT PK`, `user_id VARCHAR(255) NOT NULL`, `role VARCHAR(64) NOT NULL`, `granted_by VARCHAR(64) NULL`, `created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP`, `UNIQUE KEY uk_user_role (user_id, role)`). Add `rbac_migration_tbl(migration_key VARCHAR(100) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)` as a one-time execution ledger.
3. In a maintenance window with account writes paused, run the data changes in one transaction guarded by migration key `initial-multi-role-seller-writer-v1`. If already applied, perform verification only. Backfill every legacy role using the canonical authority mapping; never replace any existing join-table memberships.
4. Grant `Admin` to `thachnnn` and set its compatibility primary role to `Admin`, preserving all previous grants. Do not create a password, reset credentials, or activate the account as part of role seeding.
5. Grant `WRITER` to **all accounts holding `SELLER` in `user_role_tbl` at this initial migration**, including accounts where `SELLER` is secondary and inactive sellers. Use an insert-select with a `NOT EXISTS` membership check. Preserve `SELLER`, every other grant, and the existing primary role. A seller previously holding `[SELLER]` must end with `[SELLER, WRITER]`. Buyer-only accounts receive no writer grant.
6. Verify that every seller in that cutoff cohort has `WRITER`, no `(user_id, role)` duplicates exist, and `thachnnn` holds `Admin`; record the migration key in the same transaction, then commit. A failure rolls back all data changes and the ledger entry together.
7. Subsequent runs are no-ops for assignments. They must not restore `WRITER` after an Admin revokes it, re-grant a removed `Admin`, or apply this historical grant to later-created sellers. Keep role assignments operator-controlled after the initial migration.

## Frontend — session & routing

- `src/authStorage.js`: add a `roles` key to `AUTH_STORAGE_KEYS` (stored as a JSON array); `storeAuth({roles, userRole, ...})` writes both; `getStoredAuth()` returns the parsed array and falls back to `[userRole]` for sessions written before this change. `clearAuthStorage` already iterates the map, so it picks the new key up for free.
- `src/AuthContext.js`: `normalizeAuthData` keeps `roles` (already computed) and exposes it; the context value gains `roles` next to `userRole`. Add `hasRole(...names)` and `hasAnyRole(...names)` helpers (lowercase compare) so pages stop re-implementing `["admin","badminton_admin"].includes(...)`.
- `src/api/index.js`: `refreshAuthToken` persists `data.roles` (it currently keeps only `data.roles?.[0]`).
- `src/ProtectedRoute.js`: match when **any** of `auth.roles` is in `allowedRoles`; keep the `deniedRole` navigation state.
- `src/App.js`:
  - Preserve `/news` and `/news/:postUuid` as public routes outside `ProtectedRoute` (already implemented in current code). Add regression coverage for Admin access as well as anonymous browsing; only authoring controls require `WRITER`/`Admin`.
  - Add `/adminUsers` → `AdminUsersPage` inside the existing `allowedRoles={["ADMIN"]}` group.
- `src/Header.js` and `src/page/LoginPage.js`: use the shared role-set workspace precedence defined above, never `roles[0]` alone for access or landing decisions. Keep seller plan checks for `[SELLER, WRITER]` and let writer-only accounts land on `/news`. Add a `User management` nav item (`t("header.userManagement")`) for admins.
- `src/components/AccountMenu.js`: `isAdmin` via `hasAnyRole` instead of `userRole === "admin"`.

## Frontend — Admin user management page

New `src/page/AdminUsersPage.js` (route `/adminUsers`), `pubApi`-free — it uses the default `api` client with the `/publiclink` prefix exactly like `AdminHomePage` does.

- Filter row: username, name, email, role (`Select` over the five authorities; membership in any assigned role, not primary role only), status (`Select`: all / active / inactive), plus the existing 1 s debounce + Enter-to-apply pattern copied from `AdminHomePage`. `direction={{xs:"column",sm:"row"}}` + `useFlexGap`, `size="small"`, and the mobile input ergonomics the theme does not set for you (`autoCapitalize="none"`, `autoCorrect="off"`, `spellCheck={false}`, `enterKeyHint="search"` on the text filters).
- Table (`TableContainer` with `overscrollBehavior:"contain"`, `Table` `minWidth={900}`): Username · Name · Email · Roles (one `Chip` per role, `clickable={false}` + `onClick={() => {}}` per the MUI 7 rule, colour-coded: `Admin`/`Badminton_Admin` = `error`/`warning`, `WRITER` = `secondary`, `SELLER` = `primary`, `BUYER` = `default`) · Status (`Chip` `common.active` / `common.inactive`) · Must-change-password (`common.yes`/`common.no`) · Actions. Every empty value renders `\u2014`. `TablePagination` with `ROWS_PER_PAGE_OPTIONS`.
- Actions column: a `Menu` on a MUI `IconButton` (≥44 px on coarse pointers via `theme.js`), items = Add role · Revoke role · Edit · Activate/Deactivate · Reset password · Remove, each `e.stopPropagation()`. No row-level `onClick`.
- New dialogs in `src/form/`, all following the repo's submit-then-close standard (`useDelayedClose`) and the `CreateUserDialog` error-mapping shape (`errorMessage` → `message` → status → fallback):
  - `RoleManageDialog.js` — display **all** assigned roles as chips, each with its own revoke action/confirmation; provide a `Select` of unassigned grantable roles plus Add. This selector chooses an additional grant, never replaces the current roles. For `user01`, show both `SELLER` and `WRITER`; revoking `WRITER` must leave `SELLER` visible and usable. Disable duplicate/pending actions, honor self/last-role/admin guards, and update both the dialog and table from the complete returned role set after success. Reload the filtered page/count so a revoked role stops matching its filter. Do not optimistically discard other roles.
  - `EditAccountDialog.js` — full name (user_schema) and email (business row); username shown read-only.
  - `RemoveAccountDialog.js` — destructive confirm requiring the admin to type the username; explains that the sign-in identity is deleted while sale history is kept.
  - `ConfirmStatusDialog.js` — activate/deactivate confirm; the deactivate copy states the account is blocked at the next login/refresh.
- `CreateUserDialog` and the reset-password dialog **move** from `AdminHomePage` to this page.
- `src/page/AdminHomePage.js`: delete the User List `SectionBlock`, its filters, the two user-fetch effects and the reset-password dialog; keep `fetchAllUserOptions` (still feeds `CreatePlanForm` / `CreateSellerPlanDialog`) and add a `Button` navigating to `/adminUsers`.

## Frontend — News page access

- `src/page/NewsPage.js`: `canPost = isAuthenticated && hasAnyRole("admin","writer")`. The `news.create` button renders only when `canPost`; a signed-in non-writer gets a `news.noPostPermission` info alert; anonymous visitors keep `news.loginToPost`. `isAdmin` (the guideline switch) comes from `hasAnyRole("admin","badminton_admin")`.
- `src/components/news/NewsPostCard.js`: gate the edit/delete affordances on `isAuthor && canPost` — otherwise a buyer who posted before the migration sees buttons that now answer 403 at the gateway.
- `src/api/newsApi.js`: update the doc comment (writes require `Admin`/`WRITER`; votes do not).

## i18n

New `adminUsers.*` namespace (title, subtitle, filters, column headers, `roles`, `status`, `mustChangePassword`, `actions`, `noUsers`, `addRole.*`, `revokeRole.*`, `edit.*`, `remove.*`, `status.*`, `errors.*`, `success.*`), `header.userManagement`, `news.noPostPermission`, and `roles.admin|badmintonAdmin|seller|buyer|writer` display names. Role display names are translated; the authority strings sent to the API are not. Add every key to **both** `src/i18n/locales/en/translation.json` and `vi/translation.json` with real Vietnamese, and verify parity by flattening and diffing the key sets. Reuse existing `common.*` keys (`active`, `inactive`, `copy`, `copied`, `cancel`, `save`, `delete`, `done`, `loading`, `yes`, `no`) instead of adding duplicates.

## Test plan

Backend:
- `user`: `AccountRoleServiceTest` — `[SELLER]` + grant `WRITER` → `[SELLER, WRITER]`; revoke `WRITER` → `[SELLER]`; duplicate grants are no-ops; concurrent grants cannot create duplicates or lose unrelated memberships. Verify secondary-role filtering and distinct-account pagination, unchanged roles after profile edits/password reset, unknown role → 400, self-guard → 400, last-active-admin guard → 409, primary-role rewrite on revoke, and `removeAccount` clears `user_role_tbl`. Cover all six manage routes' status mapping.
- Migration: fixtures include primary and secondary sellers, inactive sellers, buyer-only accounts, and `thachnnn`. Verify preserved grants/status/credentials, every initial seller receives `WRITER`, missing `thachnnn` aborts, and rerunning after revocation does not restore a role or grant later sellers.
- `apiGateway`: extend `JwtAuthenticationWebFilterTest` — inbound `X-User-Roles` is stripped; a valid token forwards the comma-joined value; a token without roles forwards nothing. New `ApiUserServiceTest` — multi-authority mapping, single-role fallback, `disabled=true` when `active=false`. `RefreshTokenService` — refresh refused for a deactivated account. `SecurityConfig` matcher-ordering test: `/news/api/v1/public/posts/x/vote` remains permit-all, `/news/api/v1/posts` requires `WRITER`/`Admin`, `/api/v1/user/manage/list` denied. Verify login and refresh carry every role for `[SELLER, WRITER]`.
- `news-app`: `NewsPostDomainTest` — create refused with 403 for a caller without `admin`/`writer`.
- `publiclink-app`: `AdminUserManageServiceTest` — enrichment merge, email-filter short-circuit, actor propagated to every call, `CallerRoleService.evict` invoked.

Frontend (Jest + RTL, `PickerProvider` where a picker is rendered):
- `authStorage` preserves `[SELLER, WRITER]` through login, reload, and token refresh; retain fallback from a legacy session.
- `ProtectedRoute` grants on a secondary role regardless of list order and still reports `deniedRole`; seller-plus-writer keeps seller workspace access and writer-only defaults to News.
- `AdminUsersPage.test.js` — one user row displays both role chips, adding `WRITER` preserves `SELLER`, revoking `WRITER` preserves `SELLER`, duplicate options are unavailable, role filters match secondary roles, and failed mutations preserve existing chips. Also cover empty values, deactivate confirmation, typed-username removal, and mapped errors.
- `NewsPage` — composer visible for `writer`/`admin`, `news.noPostPermission` for a signed-in `buyer`, `news.loginToPost` for anonymous.
- Handler-crash regressions collect `window` `"error"` events (React 19 makes `expect(...).not.toThrow()` around `fireEvent.click` vacuous), and assertions target state changes rather than form submission.

Commands, all of which must stay green with zero skipped tests:
```bash
cd VietQrApplication && mvn -B -pl adapter,user,apiGateway,publiclink-app,news-app -am test
cd frontend/frontend-publiclink && CI=true npm test -- --watchAll=false
npx eslint@8 src --ext .js
BUILD_PATH=/tmp/pl-build npx cross-env CI=true GENERATE_SOURCEMAP=false react-scripts build
```
`build/` is tracked — never let `npm run build` dirty it (hence `BUILD_PATH`).

## Build & deploy order

`adapter` changed, so **every** module that depends on it must be rebuilt (stale-artifact trap):
```bash
mvn -pl adapter,apiGateway,user -am package -DskipTests
mvn -Pqa -pl news-app,publiclink-app -am package -DskipTests
```
Prove the artifacts rather than trusting timestamps: `unzip -p apiGateway/target/apiGateway.war WEB-INF/classes/com/qrpublic/apartment/apiGateway/gatewayConfig/SecurityConfig.class | strings | grep -E 'manage|posts'`, and `unzip -p news-app/target/news-exec.jar BOOT-INF/classes/application.properties | head -1` expecting `spring.profiles.active=qa`.

Startup order: **user service first** (Hibernate `ddl-auto=update` creates `user_role_tbl`) → run `assign-rbac-roles.sql` → apiGateway → news-app → publiclink-app → frontend. Restarting is manual in this environment.

## Assumptions, rejected alternatives, out of scope

**Assumptions**
- `thachnnn` already exists in `user_schema`; the script reports rather than creates when it does not.
- Access tokens are stateless, so their role/status claims remain effective until expiry (currently up to 1 h); new claims and deactivation checks apply at the next login/refresh. `LOGIN_TIMEOUT_MS` does not schedule refresh, so there is no 15-minute enforcement guarantee. Immediate revocation would require an additional server-side check.
- `authen-authorisation` is not on the login path (the gateway authenticates through `ApiUserService`), so its `CustomUserDetailsService` is left alone.

**Rejected alternatives**
- *Enabling `@EnableMethodSecurity` + `@PreAuthorize` in `publiclink-app`.* The gateway forwards the `Authorization` header, so it is technically possible, but publiclink-app has no `SecurityContext` population today and ~30 controllers derive identity from `X-User-ID`; turning it on would require a resource-server setup and re-auditing every endpoint. The gateway's `authorizeExchange` **is** Spring Security RBAC and is already the de-facto enforcement point.
- *Keeping one role per account.* Cannot express `SELLER` + `WRITER`, which the requirement needs.
- *Comma-separated roles inside `user_tbl.role`.* Breaks every existing `role` reader (`UserType.toUserType`, `CallerRoleService`, `SaleEnvironmentServiceImpl.generateToken`) and cannot be indexed for the role filter.
- *Letting the browser call the user module directly under a new gateway role rule.* Would add a second browser-facing admin surface next to `/publiclink/admin/v1/**` and weaken the invariant that `/api/v1/user/**` is server-to-server.
- *Cascade-deleting `publiclink-db.user` on remove.* Breaks `fk_request_created_by` and `payment_plan_user.user_id`, rewriting sale history.

**Out of scope (follow-ups)**
- Admin moderation of other people's posts (`NewsPostDomain.requireAuthor` is strictly author-only today).
- Per-permission (rather than per-role) grants and a `permission` table.
- Replacing `CallerRoleService`'s remote lookup with the forwarded `X-User-Roles` header across the nine existing seller choke points.
- An audit-log table; this iteration logs audit lines only.
