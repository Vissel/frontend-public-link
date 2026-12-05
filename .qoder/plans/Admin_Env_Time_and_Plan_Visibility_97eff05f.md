# Admin environment time control and payment plan activation/visibility

## Summary
- **Environment Detail (admin)**: three new actions — **Activate** (inactive -> active with a chosen start time + duration in hours, writing new `will_started_at` and `will_ended_at`), **Deactivate** (admin chooses "now" or a future time), **Extend** (new end, bounded by the selected active plan).
- Every environment action requires the environment to be **linked to a plan assignment**; the admin picks an ACTIVE assignment of the seller when the current link is missing or unusable.
- **Payment plan catalog (admin)**: per-plan **activate/deactivate** (only ACTIVE plans can be used) and **hide/show** (display only, no functional effect).

## Key facts that shape the implementation
- `SaleEnvironment.endedAt` is mapped `updatable = false, insertable = false` — only `SaleEnvironmentRepository.expireEnvironment` can write it, so **reactivation needs a new repository `@Modifying` update** that sets `state = true, ended_at = NULL`.
- Extending already re-mints the public link (`linkService.generateSecureUrlUntil`), because the token inside the URL was minted to expire at the previous end — the new link must be surfaced for copying.
- `SellerServiceImpl.applyWindowUpdate` refuses closed environments and clamps to `paymentPlanService.planCoverageEnd(owner)`; the new extend path must instead clamp to the **selected assignment's** `ended_date`.
- `CorePaymentPlanService.createAssignment` resolves `findByPlanCode` with **no state check**, so a deactivated plan can still be assigned today — that is the guard "only active plan can be used".
- `SelfServicePlanService.findOnSalePlan` reads `paymentPlanService.catalog()`; hidden must NOT break it, so hidden is applied only to display paths.

## 1. Backend — environment activate / deactivate / extend (publiclink-app)

New request DTOs under `saleenv/request/`:
- `ActivateEnvironmentRequest` — `requestUuid`, `planUserCode`, `startAt` (epoch millis), `durationHours` (int).
- `DeactivateEnvironmentRequest` — `requestUuid`, `endAt` (epoch millis, null/<= now means close now).
- `ExtendEnvironmentRequest` — `requestUuid`, `planUserCode` (optional when already linked), `endAt` **or** `durationHours`.

New `@Component` `domain/environment/EnvironmentTimeAdminDomain` (logic) + thin methods in `SellerService`/`SellerServiceImpl`:

- **activate**
  - Requires an inactive environment (`!state` or `will_ended_at` already past); otherwise 400.
  - Resolves the plan assignment and refuses anything that is not a plain ACTIVE assignment of the environment owner (`extendDays == null && convertsPlanUserCode == null`), reusing `CorePaymentPlanService.evaluateAssignment` / `findAssignmentByCode`.
  - New end = `startAt + durationHours`; refuses when it is not after now or is **later than the assignment's `ended_date`** (payment deadline). Plan dates are never written.
  - Slot accounting: if `env.planUserCode` differs from the selected one, `releaseOne(old)` then consume one slot on the selected assignment.
  - Writes via a new `SaleEnvironmentRepository` `@Modifying` query (`reactivateEnvironment`): `state = true, ended_at = NULL, will_started_at, will_ended_at, plan_user_code, public_link`, and re-mints the link with `generateSecureUrlUntil(reqUuid, {username: owner}, newEnd)`.
- **deactivate**
  - Requires an active environment.
  - `endAt` null / <= now: `coreSaleEnvironmentService.expireEnvironment(envId, now)` (flips state, stamps `ended_at`, releases the plan slot).
  - Future `endAt`: only `will_ended_at` is moved; the daily scheduler closes it.
- **extend**
  - Requires an active environment; plan = `planUserCode` or the current `env.planUserCode`.
  - New end must be after now and **<= that plan's `ended_date`**; refusal message names the deadline. The plan row is never modified.
  - Plan switch releases the old slot and consumes the new one; end moved later re-mints the public link.

Controller: three endpoints on `AdminController` (`/admin/v1/environment/activate`, `/deactivate`, `/extend`) using `Mono.fromCallable(...).subscribeOn(Schedulers.boundedElastic())` and throwing `ApplicationException` so `GlobalExceptionHandler` returns the `Result` envelope with `errorMessage` (admin role enforced by the gateway's `/publiclink/admin/v1/**` rule). Responses are `SaleEnvDTO` including the re-minted `publicLink`.

## 2. Backend — payment plan state and visibility

- New Liquibase changeset `changeset-051-add-payment-plan-hidden.sql` (`ALTER TABLE payment_plan ADD COLUMN hidden TINYINT(1) NOT NULL DEFAULT 0`) registered in `db.changelog-master.xml`; `PaymentPlan.hidden` + `PaymentPlanModel.hidden`.
- `PaymentPlanRepository`: keep `findAllActive()` (purchase validation), add `findAllActiveVisible()` (`plan_state = 'ACTIVE' AND hidden = false`) and `findAllByOrderByFeeAscPlanDayAsc()` (admin management list).
- "Only active can be used": `CorePaymentPlanService.createAssignment` and the conversion target must refuse a non-ACTIVE catalog plan; `SelfServicePlanService.findOnSalePlan` keeps using the **unfiltered** ACTIVE list so a hidden plan still completes an in-flight purchase.
- Display paths switch to the visible list: public `GET /api/v1/publish/plans` and `PaymentPlanAdminService.catalog()`. Existing assignments and quota are untouched by state/hidden changes.
- New admin endpoints on `PaymentPlanAdminController`: `GET /admin/v1/paymentPlan/all` (every plan with `planState` + `hidden`), `POST /admin/v1/paymentPlan/state` (`planCode`, `planState` = ACTIVE|INACTIVE), `POST /admin/v1/paymentPlan/visibility` (`planCode`, `hidden`); service methods in `PaymentPlanAdminService` on the template, unknown `planCode` -> 404.

## 3. Frontend (frontend-publiclink)

- New `src/form/EnvironmentTimeDialog.js` mounted in the `EnvironmentDetailPage` management section, with three actions gated by `detail.envStatus`:
  - Plan picker fed by `GET /admin/v1/paymentPlan/userPlans?username=<sellerName>`, filtered to ACTIVE plain rows with `remaining > 0`, showing fee / days / links / `endedDate`.
  - MUI X `DateTimePicker` (dd/mm/yyyy HH:mm, `ampm={false}`) for start/end plus an hours `TextField` that computes the end; deactivation defaults to "now".
  - Errors read `err.response.data.errorMessage`; on success the page reloads and, when the link was re-minted, the new public link is shown with a Copy button.
- New `src/form/PlanCatalogManageDialog.js` listing all plans (fee, days, links, group, state chip, hidden chip) with per-row Activate/Deactivate and Hide/Show; opened from `CreateSellerPlanDialog`'s "Existing plan" tab and from the SetupPage plan section.
- i18n keys added to **both** `en/translation.json` and `vi/translation.json` (`environmentDetail.time.*`, `planCatalog.*`); mobile rules apply (44px targets, pickers via `PickerProvider`, no native date inputs).

## Test plan
- Backend: activate (deadline refusal, plan relink releases old slot + consumes new, `ended_at` cleared, link re-minted), deactivate now vs scheduled, extend (deadline clamp, deadline row unchanged, slot accounting), plan state guard on assignment/conversion, hidden excluded from both catalogs but still purchasable by code.
- Frontend: dialog tests (plan required, hours -> end, server error surfaced, new-link copy), plan catalog dialog tests (state + hidden toggles).
- Verification: `mvn -pl publiclink-app -am test`; `CI=true npx react-scripts test --watchAll=false --runInBand`; `npx eslint src --ext .js` (0 errors); en/vi key parity; `CI=false GENERATE_SOURCEMAP=false BUILD_PATH=/tmp/pl-build npx react-scripts build` with tracked `build/` left clean.
- Runtime: publiclink-app restart (manual) applies changeset 051; frontend rebuild required.

## Assumptions
- Environment must link to a plan: activation and extension require an ACTIVE plain assignment of the seller; if `plan_user_code` is null or unusable, the admin must pick one in the dialog.
- Extension never changes plan dates; a new end past the selected plan's `ended_date` is refused with the deadline named.
- Deactivation: "now" closes immediately and releases the slot; a future time only moves `will_ended_at`.
- Hidden plans remain purchasable by code and their existing assignments keep working; hidden only removes them from catalog listings.
- Implementation order follows the request: environment features first, then the plan catalog.
