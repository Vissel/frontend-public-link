# Yoga Buyer Account Selection

## Agreed flow
```text
Type in Buyer → pause 400 ms → search
  1. BUYER full name contains text
  2. BUYER username contains text
  3. SELLER full name contains text
  4. SELLER username contains text
Stop at the first group with matches → display its results → select account

All four groups empty
  → “No account available. Do you want to create a new account?”
  → Yes: explicitly select NEW account mode
  → Save: create account and plan using the setup-link flow
```
Typing again clears the previous selection/consent and repeats the search. Clicking Yes does not create anything until Save.

## Frontend dialog
Modify `frontend-publiclink/src/components/YogaPlansManager.js` and its existing tests.

- Replace the create-mode Buyer textbox with a controlled MUI Autocomplete. Display full name, username, and role; identify options by account ID, not display name. Disable client-side filtering so server matches remain visible.
- Debounce genuine input edits by 400 ms; wait for Vietnamese IME composition to finish. Cancel obsolete requests and reject stale responses using a request sequence. Clear timers/requests on close and unmount.
- Distinguish typing, loading, matches, no matches, failure, selected account, and confirmed NEW states. Blank input and failed requests must never offer account creation.
- Support keyboard and touch selection. Ignore Autocomplete's programmatic selection/reset events when invalidating search state.
- Show 20 results initially with Load more for the same query/match group. Changing the query resets pagination. If the winning group changes during pagination, replace—not mix—the results.
- Disable Save until an account is selected or NEW is explicitly confirmed, and while a request/save is pending. Display save failures inside the dialog.
- Keep email as optional **plan contact information**, without modifying the selected account's profile. Preserve edit-mode fixed identity and existing quota/amount fields.
- Use `sx`, 44px touch targets, 16px mobile inputs, existing `--vvh` viewport sizing, and contained dropdown scrolling. No new dependencies.
- Update `src/i18n/locales/{en,vi}/translation.json`, including the `/self` description that currently promises account creation for every plan. Existing-account success closes and refreshes the table; NEW retains the copyable setup-link dialog.

## Explicit account contract
Extend `publiclink-app/.../yoga/request/SellerPlanUpsertRequest.java` with an `account` object:
```json
{"mode":"EXISTING","userId":"<identity ID>","username":"<canonical login>"}
```
or:
```json
{"mode":"NEW","fullName":"<confirmed typed name>"}
```
Keep token, buyerEmail, totalDays, quotaType, and amountVnd unchanged. Creation requires a valid discriminator; missing account information returns 400, never implicitly NEW. Update requests retain their current identity behavior.

## Account-search API
Extend `YogaSellerController`, `YogaSellerService`, and `SellerPaymentPlanDomain` under `publiclink-app/src/main/java/com/qrpublic/apartment/`.

- Add `GET /api/v1/yoga/seller/plan/accounts?token=...&query=...&page=0&size=20` returning `{accounts, total, matchGroup}`. Empty results contain `accounts: []`.
- Validate the caller's ownership/admin access to the Yoga page before searching. Identity comes from the validated gateway header.
- Trim input; accept 1–100 characters, return empty without querying for blank input, require nonnegative pages, and cap page size at 50.
- Search the **authoritative user service**, not only publiclink's local business-user table. Reuse `OperatedUserClient.listAccounts` and the internal `/api/v1/user/manage/list` contract for the four sequential queries. Stop on the first positive total, even if the requested page is exhausted.
- Match case-insensitively with literal contains semantics. Add an opt-in literal-search flag to `AccountListRequest` and escaping in the identity query path; do not change existing admin wildcard behavior.
- Match effective roles, including role grants; deduplicate accounts and retain stable username ordering. Include inactive matches with an unavailable label, but disallow selecting them. They remain existing accounts, not grounds for NEW creation.
- Return only ID, username, full name, roles, and active status. Never expose password-bearing authentication DTOs or arbitrary admin-list fields.
- Preserve failures as HTTP errors. Keep blocking JPA work on `boundedElastic`; compose new remote lookups reactively with timeouts. Internal management APIs remain gateway-denied.

## EXISTING account branch
Replace unconditional username generation/provisioning in `SellerPaymentPlanDomain.createPlan`.

- Resolve the selected username exactly through the safe internal account-list API using a nonempty singleton `usernames` filter. Require exactly one identity, matching `userId`, active status, and BUYER or SELLER membership; stale selection returns 409.
- Derive username and full name server-side. **Do not generate/reset credentials, change roles, rename the account, or issue a setup link**, including for an existing account awaiting password setup.
- Preserve an existing local business-user row unchanged. If absent, create only that local row from the verified identity; retain SELLER type when the account has that role, otherwise BUYER. Never create another remote identity.
- Use `AccountPasswordStatusService` for password status.
- Preserve the existing unique `(env_id, buyer_username)` rule. A duplicate plan returns 409 and a localized instruction to use Edit; never bypass it by creating another username.
- Preserve structured error details for search/create while retaining the existing successful plan-response shape.

## Explicit NEW branch and credential safety
- Recheck the four search groups before provisioning. If matches appeared since confirmation, return 409 and require reselection; an upstream failure must not fall through to creation.
- Retain generated usernames and the current account → local buyer → plan → setup-link behavior **only for explicit NEW**. Full name remains unchanged. Username collision suffixes are limited to this branch and checked against both identity and local records.
- The current `generateAccount` resets existing accounts. Add a separate create-only generated-account operation under `/api/v1/user/manage/**`, with narrow adapter/client contracts. Existing or concurrently duplicated usernames return 409 without modifying any account; no passwords are returned. Leave intentional admin reset flows unchanged.
- Enforce username uniqueness in the user service's entity/database schema. A duplicate-data preflight is a rollout gate: report existing conflicts and stop; do not merge/delete historical accounts automatically. Retry confirmed username collisions within the current generator's bounded attempt limit; never retry ambiguous timeouts as if creation had failed cleanly.
- Issue setup links only after successful NEW provisioning. Also guard the existing resend endpoint: require prior trusted SETUP-token provenance for the same username/requesting seller and unfinished password setup. Merely attaching an existing account must not grant password-reset authority. Keep the frontend Resend button disabled.

## Verification and boundaries
- Frontend tests: debounce, IME, stale responses, repeated searches/selections, pagination, empty-result confirmation, revoked consent, search errors, both payload modes, no EXISTING setup link, and unchanged editing/quota displays.
- Backend tests: all four priority branches and short-circuiting, literal contains, multi-role/inactive identities, first-group pagination, authorization, upstream failures, exact identity validation, missing local row, duplicate plan, unchanged EXISTING credentials/roles, explicit NEW, concurrent username conflict, and resend protection.
- Run targeted then full frontend tests with zero skips, ESLint, exact EN/VI locale parity, and an isolated CRA build using `BUILD_PATH=/tmp/pl-build`; leave tracked `build/` untouched.
- Run backend reactor tests: `mvn -pl user,publiclink-app,apiGateway -am test`.
- DAYS/BOOKINGS semantics and one-plan-per-account-per-page remain unchanged. Existing duplicate accounts/plans are not automatically repaired. Coordinate frontend/backend contract rollout; deployment and application restarts remain manual.