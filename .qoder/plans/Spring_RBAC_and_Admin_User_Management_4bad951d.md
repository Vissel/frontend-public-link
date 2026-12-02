# Spring RBAC + Admin User Management

## Summary

Today authorization is a single string: `user_schema.user_tbl.role` → `FindUserResponse.role` → `ApiUserService` builds **one** authority → gateway `hasAnyAuthority("Admin","Badminton_Admin")` on a few path prefixes. Downstream services receive only `X-User-ID`; `publiclink-app` re-reads the role remotely (`CallerRoleService`) and its `@PreAuthorize` annotations are inert (`@EnableMethodSecurity` is commented out in `app_config/SecurityConfig`).

This plan makes roles a **set** per account, keeps the gateway as the single enforcement point, propagates roles downstream, adds a `WRITER` role that gates news writes, lets Admin open `/news`, and ships an Admin user-management page.

**Confirmed decisions:** multi-role join table · news writes gated on `WRITER`/`Admin` (votes stay open to any signed-in account) · "remove" hard-deletes the identity and keeps the `publiclink-db` business row · initial assignment via an idempotent SQL script.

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
- **Primary role** stays `user_tbl.role` (unchanged semantics). It is always the first element of the returned `roles` list, so the JWT `role` claim (`roles.get(0)` in `JwtTokenProducer`) keeps its current value and `LoginPage`/`Header` workspace routing is unaffected.
- **Capability checks** use the role *set*; **workspace routing** uses the primary role.
- Frontend normalization stays lowercase (`normalizeRole`), so `WRITER` → `writer`.

## Backend — `adapter` (shared contracts)

New `com.qrpublic.apartment.adapter.security.Role` enum: `ADMIN("Admin")`, `BADMINTON_ADMIN("Badminton_Admin")`, `SELLER("SELLER")`, `BUYER("BUYER")`, `WRITER("WRITER")`, with `getAuthority()`, `fromAuthority(String)` (case-insensitive, `Optional`), `authoritiesOf(Role...)` → `String[]` for gateway matchers, and `ADMIN_AUTHORITIES` = `{Admin, Badminton_Admin}`.

`FindUserResponse` gains `List<String> roles` (primary first) and `Boolean active`. Both are additive; existing consumers keep reading `role`.

New request/response DTOs under `adapter/.../user/request` and `.../response` for the manage API: `AccountListRequest` (`page`, `size`, `username`, `name`, `role`, `active`, `usernames`), `AccountDTO` (`userId`, `username`, `fullName`, `primaryRole`, `roles`, `active`, `mustChangePassword`, `createdAt`), `AccountPageResponse` (`total`, `listAccount`), `RoleChangeRequest` (`userName`, `role`, `actor`), `AccountStatusRequest` (`userName`, `active`, `actor`), `AccountUpdateRequest` (`userName`, `fullName`, `actor`), `AccountRemoveRequest` (`userName`, `actor`), `AccountRemoveResponse` (`username`, `deleted`, `message`).

> `news-app` deliberately has **no** adapter dependency (see its `pom.xml` comment) — it gets a local constant holder instead of `Role`.

## Backend — `user` module (identity + role storage)

**New entity/repo.** `entity/UserRoleEntity` → `@Table(name = "user_role_tbl")`, fields `Long id` (`@GeneratedValue IDENTITY`), `String userId`, `String role`, `String grantedBy`, `Timestamp createdAt` (`insertable=false, updatable=false`). **No `@OneToMany` on `UserEntity`** — a separate repository avoids the orphan-collection trap already hit elsewhere in this codebase. `repository/UserRoleRepository`: `findByUserId`, `findByUserIdIn(Collection<String>)`, `existsByUserIdAndRole`, `deleteByUserIdAndRole`, `deleteByUserId`, `countByRoleAndActive(...)` (JPQL join to `UserEntity` for the last-admin guard).

**New `service/AccountRoleService`** — the only place roles are written:
- `rolesOf(userId)` → primary role first, then the remaining `user_role_tbl` rows, de-duplicated.
- `mirrorPrimaryRole(userEntity, grantedBy)` — inserts the primary role into `user_role_tbl` if absent. Called from `createNewUser`, `doRegisterAdmin`, `doGenerateAccount` and `doUpdateUser` so the two stores can never diverge.
- `addRole(userName, role, actor)` / `revokeRole(userName, role, actor)` — validate against `Role.fromAuthority` (unknown → 400); on `revokeRole` of the primary role also rewrite `user_tbl.role` to the highest-priority remaining role (`Admin` > `Badminton_Admin` > `SELLER` > `BUYER` > `WRITER`), or refuse when it is the last role.
- `setActive(userName, active, actor)` — writes `is_active` only; never touches the password.
- `removeAccount(userName, actor)` — deletes `user_role_tbl` rows, then the `user_tbl` row (existing `deleteUserByUsername` semantics, which cascade `profile_tbl` / `user_auth`).
- Guards, all throwing a business error with an explicit code: **self-guard** (`actor.equals(userName)` → 400 "You cannot change your own roles/status"), **last-active-admin guard** (revoke `Admin` / deactivate / remove the last active `Admin` → 409). Every mutation logs one audit line `actor → target : change`.

**New `controller/UserManageController`** at `@RequestMapping("/api/v1/user/manage")`, all `POST`, all returning `Result<T>` like `UserController.passwordStatus`: `/list`, `/roles/add`, `/roles/revoke`, `/status`, `/update`, `/remove`. `/list` paginates `user_tbl` (Specification or a JPQL query with `:username`/`:name`/`:role`/`:active`/`:usernames` null-tolerant predicates, mirroring `UserRepository.findByFilters`), then batch-loads roles with `findByUserIdIn` — one extra query per page, never N+1.

**Existing code touched**
- `UserServiceImpl.mapToFoundUserResponse` → also set `roles` (via `AccountRoleService.rolesOf`) and `active`.
- `doUpdateUser` currently forces `updateIsActive(existingUser, true)`. Change it to preserve the existing flag unless the request carries one — otherwise every profile edit silently reactivates a deactivated account.
- `doDeleteUser` → also delete `user_role_tbl` rows.
- `UserService`/`UserServiceImpl` gain the six manage methods, each wrapped in `transactionTemplate.execute(...)` on `Schedulers.boundedElastic()` exactly like the existing ones.

## Backend — `apiGateway` (enforcement)

1. `constant/FilterConstant`: add `USER_ROLES_HEADER = "X-User-Roles"`.
2. `filter/JwtAuthenticationWebFilter`: strip `X-User-Roles` from the inbound request in the same `headers.remove(...)` block as `X-User-ID` (it is spoofable otherwise), then re-attach it on the forwarded exchange as `String.join(",", roles)`. Add it to the CORS `setExposedHeaders` list in `SecurityConfig`.
3. `service/ApiUserService.buildUserDetails`: one `SimpleGrantedAuthority` per entry of `response.getRoles()`, falling back to `List.of(response.getRole())` when `roles` is null/empty (keeps an older user service working). Add `.disabled(Boolean.FALSE.equals(response.getActive()))` — **`is_active` is not enforced today**, so deactivation currently does nothing at login.
4. `authentication/RefreshTokenService`: `resolveUserContext` prefers `user.getRoles()`, then the single role, then the cached roles; and the refresh is refused with `ErrorCode.AUTHENTICATION_FAILED` when `Boolean.FALSE.equals(user.getActive())`. This is the real revocation point (browser refreshes at 15 min via `LOGIN_TIMEOUT_MS`; access-token TTL is 1 h).
5. `gatewayConfig/SecurityConfig` — replace the string literals with `Role` constants and add, **in this order** (Spring evaluates matchers top-down):
   - `/api/v1/user/manage/**` → `denyAll()` — **must precede** the existing `/api/v1/user/**` permit-all; server-to-server only, same fencing as `/api/v1/user/passwordStatus`.
   - `/news/api/v1/posts/*/vote` → `authenticated()` — **must precede** the write gate below, or buyers lose voting.
   - `/news/api/v1/posts` and `/news/api/v1/posts/**` → `hasAnyAuthority(SELLER-writer set)` i.e. `hasAnyAuthority("Admin","WRITER")`.
   - `/news/api/v1/admin/**` → `Role.ADMIN_AUTHORITIES` (unchanged behaviour).
   - `/api/v1/user/admin/internal/**`, `/publiclink/admin/v1/**` → `Role.ADMIN_AUTHORITIES` (unchanged behaviour, now expressed via the registry).
   - `/news/api/v1/public/**` stays permit-all.

## Backend — `news-app` (WRITER gate, second layer)

New `security/CallerRoles` helper (no adapter dependency): parses `X-User-Roles` into a lowercase `Set<String>`, with `canPost()` = contains `admin` or `writer`. `NewsWriteController.create` and `NewsAdminController.createGuideline` read the header and pass it to `NewsService.create` → `NewsPostDomain.create`, which throws `ApplicationException("You are not allowed to post.", 403)` when `canPost()` is false. Edit/delete stay author-only (the gateway gate already covers the role), and votes are untouched.

## Backend — `publiclink-app` (admin proxy + enrichment)

New `service/AdminUserManageService` following the documented pattern (`publicLinkServiceTemplate.execute` → `Result<T>`) and a new `domain/user/AccountManageDomain` holding the flow logic:
- `listAccounts(...)` — calls `OperatedUserClient.listAccounts`; enriches the page with `UserRepository.findByUserNames(usernames)` (already exists) adding `email`, business `type` and `hasBusinessRow`; when the caller supplied an **email** filter, resolve candidate usernames from `publiclink-db.user` first (new `UserRepository.findUserNamesByEmailContaining`) and pass them as the `usernames` filter — return an empty page without a remote call when nothing matches. Email cannot be filtered inside `user_schema`, and this keeps parity with the current table.
- `addRole` / `revokeRole` / `setActive` / `updateAccount` / `removeAccount` — forward to the user module with `actor = adminUsername`. `updateAccount` also writes `name`/`email` on the local business row when one exists. `removeAccount` deletes **only** the identity and leaves the business row so `fk_request_created_by` and `payment_plan_user.user_id` stay intact.
- After any role change, call a new `CallerRoleService.evict(username)` so the 5-minute admin cache does not serve a stale verdict.

`integration/OperatedUserClient` gains the six matching methods (same `WebClient` + `ParameterizedTypeReference<Result<...>>` style, base URL `${user.service.url}/api/v1/user` → add `/manage/...` paths).

`controller/AdminController` gains `POST /admin/v1/userManage/list`, `/roles/add`, `/roles/revoke`, `/status`, `/update`, `/remove`. All inherit the gateway's `/publiclink/admin/v1/**` admin gate; each takes `@RequestHeader(HeaderConstant.USER_ID_HEADER) String adminUsername` as the actor. DTOs live in `user/request` and `user/response` next to `AdminCreateUserRequest`; `AdminAccountResponse` carries `username`, `name`, `email`, `roles`, `primaryRole`, `active`, `mustChangePassword`, `businessType`, `hasBusinessRow`.

`domain/user/AdminUserDomain.parseRole` stays SELLER/BUYER-only — account **creation** still mints a business actor; extra roles are granted afterwards through "Add role". Granting `Admin` from the UI is now possible by design (that is what role management means), protected by the self-guard, the last-active-admin guard and the audit log; this deliberately supersedes the old "admins are provisioned server-side only" invariant.

**Cosmetic, zero runtime change:** delete the three inert `@PreAuthorize` annotations (`AdminService`, `SaleEnvironmentServiceImpl` class + its `permitAll()` method, `SellerServiceImpl`) and their imports, replacing each with a one-line comment naming the gateway rule that actually enforces it. Method security stays disabled — see *Rejected alternatives*.

## Data migration

New `publiclink-deployment/deploy/mysql/assign-rbac-roles.sql` (style matches `create-news-schema.sql` / `split-authen-db-user.sql`: header comment explaining why, run-against note, verification `SELECT`s at the end). Run against `user_schema` **after** the new user service has booted once.

1. `CREATE TABLE IF NOT EXISTS user_role_tbl` with exactly the shape Hibernate generates (`id BIGINT AUTO_INCREMENT PK`, `user_id VARCHAR(255) NOT NULL`, `role VARCHAR(64) NOT NULL`, `granted_by VARCHAR(64) NULL`, `created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP`, `UNIQUE KEY uk_user_role (user_id, role)`).
2. Backfill every existing account: `INSERT IGNORE INTO user_role_tbl (user_id, role, granted_by, created_at) SELECT user_id, role, 'migration', NOW() FROM user_tbl WHERE role IS NOT NULL AND role <> ''`.
3. `thachnnn` → Admin: `UPDATE user_tbl SET role='Admin' WHERE username='thachnnn'` plus `INSERT IGNORE ... ('Admin')` into `user_role_tbl`. Existing secondary roles are kept. The script must fail loudly (a `SELECT` that returns the row count, with a comment) if `thachnnn` does not exist rather than silently doing nothing.
4. Every seller also gets `WRITER`: `INSERT IGNORE ... SELECT user_id,'WRITER','migration',NOW() FROM user_tbl WHERE UPPER(role)='SELLER'`. Buyers are deliberately **not** granted `WRITER`.
5. **Pre-flight report (must be read before applying):** `SELECT username, role, is_active FROM user_tbl WHERE is_active = 0 OR is_active IS NULL`. Because step 3 of the gateway change makes `is_active` actually block login and refresh, any account already sitting at `0` loses access the moment this ships. The script prints them; the operator reactivates or accepts knowingly.
6. Idempotent by construction (`IF NOT EXISTS` + `INSERT IGNORE` + a `WHERE`-guarded `UPDATE`), so re-running is safe.

## Frontend — session & routing

- `src/authStorage.js`: add a `roles` key to `AUTH_STORAGE_KEYS` (stored as a JSON array); `storeAuth({roles, userRole, ...})` writes both; `getStoredAuth()` returns the parsed array and falls back to `[userRole]` for sessions written before this change. `clearAuthStorage` already iterates the map, so it picks the new key up for free.
- `src/AuthContext.js`: `normalizeAuthData` keeps `roles` (already computed) and exposes it; the context value gains `roles` next to `userRole`. Add `hasRole(...names)` and `hasAnyRole(...names)` helpers (lowercase compare) so pages stop re-implementing `["admin","badminton_admin"].includes(...)`.
- `src/api/index.js`: `refreshAuthToken` persists `data.roles` (it currently keeps only `data.roles?.[0]`).
- `src/ProtectedRoute.js`: match when **any** of `auth.roles` is in `allowedRoles`; keep the `deniedRole` navigation state.
- `src/App.js`:
  - Move `/news` **out** of the `SELLER|BUYER` group into its own public `<Route>` (no `ProtectedRoute`). Reads are permit-all at the gateway and `NewsPage` already renders a `news.loginToPost` alert for anonymous visitors — the current placement contradicts the comment right above it and is exactly why Admin is bounced to `/login`.
  - Add `/adminUsers` → `AdminUsersPage` inside the existing `allowedRoles={["ADMIN"]}` group.
- `src/Header.js`: `isAdmin` from `hasAnyRole("admin","badminton_admin")`; `homeTarget` = `/adminHome` if any admin role, else `/sellerHome` if `seller`, else `/morePlan`; add a `User management` nav item (`t("header.userManagement")`) for admins.
- `src/components/AccountMenu.js`: `isAdmin` via `hasAnyRole` instead of `userRole === "admin"`.

## Frontend — Admin user management page

New `src/page/AdminUsersPage.js` (route `/adminUsers`), `pubApi`-free — it uses the default `api` client with the `/publiclink` prefix exactly like `AdminHomePage` does.

- Filter row: username, name, email, role (`Select` over the five authorities), status (`Select`: all / active / inactive), plus the existing 1 s debounce + Enter-to-apply pattern copied from `AdminHomePage`. `direction={{xs:"column",sm:"row"}}` + `useFlexGap`, `size="small"`, and the mobile input ergonomics the theme does not set for you (`autoCapitalize="none"`, `autoCorrect="off"`, `spellCheck={false}`, `enterKeyHint="search"` on the text filters).
- Table (`TableContainer` with `overscrollBehavior:"contain"`, `Table` `minWidth={900}`): Username · Name · Email · Roles (one `Chip` per role, `clickable={false}` + `onClick={() => {}}` per the MUI 7 rule, colour-coded: `Admin`/`Badminton_Admin` = `error`/`warning`, `WRITER` = `secondary`, `SELLER` = `primary`, `BUYER` = `default`) · Status (`Chip` `common.active` / `common.inactive`) · Must-change-password (`common.yes`/`common.no`) · Actions. Every empty value renders `\u2014`. `TablePagination` with `ROWS_PER_PAGE_OPTIONS`.
- Actions column: a `Menu` on a MUI `IconButton` (≥44 px on coarse pointers via `theme.js`), items = Add role · Revoke role · Edit · Activate/Deactivate · Reset password · Remove, each `e.stopPropagation()`. No row-level `onClick`.
- New dialogs in `src/form/`, all following the repo's submit-then-close standard (`useDelayedClose`) and the `CreateUserDialog` error-mapping shape (`errorMessage` → `message` → status → fallback):
  - `RoleManageDialog.js` — current roles as chips with a revoke affordance + a `Select` of grantable roles and an Add button; one dialog serves both add and revoke.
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
- `user`: `AccountRoleServiceTest` — add/revoke/mirror, unknown role → 400, self-guard → 400, last-active-admin guard → 409, primary-role rewrite on revoke, `removeAccount` clears `user_role_tbl`. `UserManageControllerTest` (or `@WebFluxTest`) for the six routes' status mapping.
- `apiGateway`: extend `JwtAuthenticationWebFilterTest` — inbound `X-User-Roles` is stripped; a valid token forwards the comma-joined value; a token without roles forwards nothing. New `ApiUserServiceTest` — multi-authority mapping, single-role fallback, `disabled=true` when `active=false`. `RefreshTokenService` — refresh refused for a deactivated account. `SecurityConfig` matcher-ordering test: `/news/api/v1/posts/x/vote` authenticated, `/news/api/v1/posts` requires `WRITER`, `/api/v1/user/manage/list` denied.
- `news-app`: `NewsPostDomainTest` — create refused with 403 for a caller without `admin`/`writer`.
- `publiclink-app`: `AdminUserManageServiceTest` — enrichment merge, email-filter short-circuit, actor propagated to every call, `CallerRoleService.evict` invoked.

Frontend (Jest + RTL, `PickerProvider` where a picker is rendered):
- `authStorage` roles round-trip + fallback from a legacy session.
- `ProtectedRoute` grants on a secondary role and still reports `deniedRole`.
- `AdminUsersPage.test.js` — renders rows/chips/`\u2014`, add-role and revoke-role issue the right request bodies, deactivate asks for confirmation, remove requires the typed username, a failed call surfaces the mapped message.
- `NewsPage` — composer visible for `writer`/`admin`, `news.noPostPermission` for a signed-in `buyer`, `news.loginToPost` for anonymous.
- Handler-crash regressions collect `window` `"error"` events (React 19 makes `expect(...).not.toThrow()` around `fireEvent.click` vacuous), and assertions target state changes rather than form submission.

Commands, all of which must stay green with zero skipped tests:
```bash
cd VietQrApplication && mvn -B -pl adapter,user,apiGateway,publiclink-app,news-app -am test
cd frontend/frontend-publiclink && npx jest --watchAll=false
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
- Access tokens are stateless, so a deactivation or role change takes effect at the next refresh (≤15 min in the browser, ≤1 h worst case for an already-issued token). Accepted; the alternative is a per-request Redis lookup in the gateway.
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
