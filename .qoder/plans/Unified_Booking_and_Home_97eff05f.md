# Unified Booking and Home

## Confirmed behavior
- Classes become inactive **at their start time**, using **Asia/Ho_Chi_Minh (UTC+7)**.
- Booking lists/history cover **STANDARD, YOGA_BOOKING, and BADMINTON_COURT**.
- Seller lists group by **full name**, including entered guest names. Guest records visibly show **Guest / Khách**. This is display grouping only; account identity still controls access.
- Rename the seller home to a shared **Home**, at **`/home`**, for buyers and sellers.
- Yoga buyer transfer confirmation immediately marks the booking paid, as requested. This records buyer-reported payment, not bank verification.

## Yoga time correctness
**Files:** `src/components/YogaSection.js`, `src/util/yoga.js`; backend `domain/yoga/YogaEnvAccess.java`, `YogaBookingDomain.java`, and `core/service/CoreYogaBookingService.java` under `publiclink-app/src/main/java/com/qrpublic/apartment/`.

- Current reads depend on the database timezone and a fetched `past` flag; booking writes only reject earlier dates. The deployed timezone has not been verified.
- Introduce an injectable yoga schedule clock fixed to Vietnam time. Calculate each occurrence start from its date/time; reject when `now >= startsAt`, including stale/direct API requests. Recheck under the existing class lock before creating a booking or consuming quota.
- Return `serverNow`, `timeZone`, and offset-bearing `startsAt`. Use a server-calibrated frontend clock and a timer for the next start boundary; recover when the tab becomes visible. Do not depend on the visitor’s timezone.
- Apply the same computed past state to calendar colors, range rows, availability chips, next-class selection, and booking controls. Guard click handlers as well as buttons.
- Keep past attendees inspectable by sellers. Do not deactivate the recurring class template.
- Preserve the existing **seven-hour calendar viewport** and class-aware autofocus. Do not change global UTC timestamp storage.

## Collapsed lists and six-row scrolling
**Files:** `YogaSection.js`, `BadmintonSection.js`, `src/page/PublinkPage.js`; introduce reusable booking-list components and a scoped loading/filter hook.

### Classes in date range
- “Lớp trong khoảng ngày” starts collapsed, with **no `/classes` request**.
- Expansion triggers loading/revalidation. Remove the initial auto-load and guard every polling/mutation refresh so collapsed sections remain unfetched; mutations mark them stale.
- Use independent loading, error, retry, and empty states.
- Fixed table viewport: **six 64px body rows plus a sticky 56px header**; scroll vertically for more. Clamp to the visible mobile viewport when necessary and retain horizontal scrolling.

### Booking list
- Place below the yoga date-range section and below the corresponding booking/order content for other product types. Start collapsed and empty; expansion triggers the API.
- Seller/authorized admin: full-name groups expandable into all matching bookings, including class/court, coach, date/time, paid/status, and applicable quantity/delivery details.
- Normalize grouping names by trimming and lowercasing while retaining accents. Same-named people intentionally share a display group; each record retains its username or Guest label.
- Logged-in buyer, including a seller visiting another seller’s product: show only their own bookings/orders for that product, across dates. Guests see a sign-in prompt and trigger no private-list request.
- Filter cached JavaScript records first by buyer/account, class/court/coach, dates, status, and payment. If no cached match exists, use a **300ms-debounced API fallback**. Cancel/ignore obsolete responses.
- Provide pagination/load-more and explicit server search for matches beyond the cache. Clearly distinguish cached matches from complete server results.
- Use six-row scrollable tables, with separate continuation for large buyer groups. Refresh only expanded lists after changes; invalidate collapsed ones.
- Preserve standard order paid/delivery/note actions and badminton confirmation/cancellation/resume tools. Replace duplicate eager history displays without changing badminton’s payment workflow.

## Authorized cross-product API and identity
**Existing files:** `controller/PageController.java`, `order/OrderImpl.java`, `entity/Order.java`, yoga service/domain/core classes, and `saleenv/impl/SaleSpaceServiceImpl.java`.

**New backend read surface:** a booking controller/service, purpose-specific DTOs, and projection repository.

| Endpoint | Behavior |
|---|---|
| `POST /api/v1/bookings/product` | Product token, filters, page/size; owner gets name groups, authenticated non-owner gets self-only records. |
| `POST /api/v1/bookings/product/items` | Paginated group records with ownership rechecked. |
| `POST /api/v1/bookings/history` | Authenticated caller’s purchases across all products, without requiring an active product link. |

- Identity comes from the validated gateway caller, never a submitted username or full name. Reuse `CallerRoleService` ownership/admin checks.
- Add nullable `order.buyer_username` and carry identity through order creation. Owner-entered walk-in orders stay guest records rather than becoming the seller’s purchases.
- Fix yoga PAYG identity capture: an entered/prefilled name must not discard the authenticated buyer username. Seller-on-behalf plan accounts remain explicit; named walk-ins remain guests.
- Validate class/booking/environment binding on booking, cancellation, and payment operations.
- Remove ordinary order lists from the public page’s initial payload; load through the authorized lazy endpoint. Preserve separately authorized admin-detail behavior. Enforce ownership on reused standard-order paid/delivery/note mutations.
- Read the existing order, yoga, and badminton tables; use database-paginated projections and `UNION ALL` for cross-type history, not full in-memory scans.
- Default page size **30**, maximum **100**. Sort records by creation time descending with type-qualified ID tie-breakers; groups by latest booking. No implicit date cutoff.
- Common record fields: type-qualified ID, product/environment/request and available link, buyer name/account/guest, creation date, service date/time, class/court/coach, quantity, native status, payment status, and applicable attendance/delivery fields. Do not expose seller-private notes in self-only responses.
- Preserve badminton’s distinction between awaiting confirmation and confirmed payment. Execute blocking repository work on bounded-elastic threads.

## Shared Home and Booking history
**Files:** rename `src/page/SellerHome.js` and its test to `Home.js` / `Home.test.js`; update `App.js`, `Header.js`, `util/roles.js`, `util/planGroup.js`, `LoginPage.js`, `PlanSelectPage.js`, related navigation/tests, and both locale files.

- `/home` accepts BUYER and SELLER. Update internal destinations and rename the `sellerHome` translation namespace to `home`.
- Keep `/sellerHome` as a compatibility redirect preserving query parameters and navigation state.
- Preserve admin/writer landing precedence and existing return-to-product/login flows.
- Gate seller controls and seller API requests using the complete role set. Buyers load their profile from `/api/v1/account/self`; they never call seller environment/plan-management endpoints.
- Add **Booking history / Lịch sử đặt chỗ và đơn hàng** below Sale environments or its empty state. Buyers see history even without any selling environments.
- History starts collapsed and loads on expansion, using the same table/filter behavior as product-level self bookings, plus product information.
- Show personal purchases only—not sales made by the seller. Keep history loading/errors independent of seller information and plan checks.
- Home remains accessible without an active seller plan; existing plan requirements for creating sales remain enforced.

## Yoga booking → transfer → payment status
**Files:** `YogaSection.js`, `PublinkPage.js`, `EnvironmentTransferCard.js`; yoga public/seller/admin controllers and services, `YogaBookingDomain.java`, `CoreYogaBookingService.java`, and `entity/YogaBooking.java`.

### Buyer flow
1. Keep the name/plan selection form. Submitting creates the booking **once**.
2. For guest or authenticated PAYG bookings, replace the dialog content with transfer instructions using the existing read-only transfer card, QR enlargement, and copy controls.
3. **Confirm transfer** calls the payment endpoint; only successful persistence closes the dialog and displays success.
4. Close/Escape/backdrop preserves the booking as unpaid. Payment failure leaves the saved booking and retryable dialog intact; never recreate the booking on payment retry.
5. Without attached transfer information, show “booking saved/unpaid—contact seller” and disable buyer confirmation.
6. Buyer PLAN bookings retain existing paid/quota behavior and skip the transfer step.

### Seller flow
- After booking, show **Paid / Not paid** buttons. Apply the explicit choice and close on success; dismissal preserves the current status.
- Support the same status choice for plan bookings without changing quota consumption. Payment changes must preserve attendance.

### Backend contract and protection
- Extend booking creation with a dedicated response containing booking, environment transfer instructions, and an anonymous confirmation credential when applicable. Update all clients, including admin mode.
- Add `POST /api/v1/publish/yoga/payment/confirm` and a narrow seller `/api/v1/yoga/seller/booking/payment` endpoint, with an admin-mode equivalent.
- Authenticated confirmation requires exact booking ownership. Guest confirmation requires a **256-bit random booking-bound capability**, stored only as a hash, expiring after **24 hours**. Return its raw value only during creation and retain it only in browser memory—not URLs, logs, or lists.
- Lock payment updates, make confirmation retries idempotent, reject cancelled/wrong-environment records, and prevent replay from undoing later seller corrections. Record confirmation source/time; seller corrections invalidate pending guest authorization.
- A valid confirmation can complete after class/link expiry for an existing BOOKED PAYG record; verify link signature/environment binding without reopening booking availability.
- Keep bank automation, new pricing rules, and badminton payment-state changes out of scope.

## Migration and historical-data limits
Append Liquibase changesets after the current `045`, registered in `db.changelog-master.xml`:
- Nullable standard-order buyer identity and buyer/date lookup indexes.
- Yoga confirmation credential, expiry/consumption/payment-source metadata, and relevant lookup indexes.
- Replace unconditional yoga `(class, date, username)` uniqueness with active-booking uniqueness so cancellation followed by rebooking works without losing history.

Historical standard orders and yoga PAYG bookings without account identity remain guest/unlinked records. They can be grouped by name for the seller but **must not be claimed into personal history by name matching**. Preserve existing paid/attended values; do not invent historical prices or reconstruct unavailable historical class snapshots.

## Verification
- Freeze time at **04/12/2026 22:16 UTC+7**: all earlier-started classes gray, future classes bookable. Cover exact start, midnight, stale tabs, and non-Vietnam browser/server timezones.
- Assert direct API past/cross-environment booking refusals consume no quota; preserve seven calendar rows and autofocus.
- Assert no collapsed-list requests on mount, polling, or mutation; expansion fetches, six-row height/scrolling works, errors are retryable.
- Cover full-name grouping, guest badges, identical names belonging to different accounts, self-only access, all product types, repeated bookings, pagination, local hits/no API, fallback, and stale-response races.
- Cover `/home`, legacy redirects, role-set routing, buyer absence of seller calls, and history surviving seller-section failures.
- Cover guest/authenticated confirm versus dismissal, seller paid/unpaid, unchanged PLAN quotas/attendance, missing bank details, credential expiry/replay/binding, and cancellation/rebooking migrations.
- Run targeted then full CRA Jest: `CI=true npm test -- --watchAll=false --runInBand`; ESLint 8 with zero errors; flattened en/vi locale parity; production build with `CI=true GENERATE_SOURCEMAP=false BUILD_PATH=/tmp/pl-build npm run build` so tracked `build/` stays untouched.
- Run `mvn -pl publiclink-app -am test`, including repository/migration tests. Keep mobile viewport, touch-target, input, and dialog standards covered.

No implementation, deployment, restart, commit, or test execution has occurred during planning.