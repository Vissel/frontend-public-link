# News and Comment Uplift — Moderation, Media, and Pagination

## Active scope and confirmed decisions
- Extend the existing `news-app` and `comment-app`, retaining their separate databases and current public reading/voting/sharing behavior. This active section supersedes the historical design preserved below; do not rebuild those modules or reapply their baseline migrations.
- Admin means either existing admin authority (`Admin`, `Badminton_Admin`). Poster means the original author with an existing authoring role (`WRITER` or admin); this work does not grant posting rights to ordinary readers.
- Search is JavaScript-only over the current page's loaded title/content, not all posts. The backend returns 20 NEWS posts per numbered page.
- Poster deletion is strictly limited to the first 12 hours from original creation, even with an admin DELETE request. Admin deletion has no age restriction.
- Every unresolved EDIT/DELETE request automatically soft-deletes its post at its chosen deadline. There is no per-request opt-out.
- Only an actual edit by the original poster satisfies an EDIT request. An administrator editing someone else's post does not satisfy it or stop automatic deletion.
- Post media supports images, videos, and downloadable files, including addition/removal during editing. Comment upload types/limits are not widened.
- Admin restoration is available for 24 hours after deletion. Ordinary actions belong on the news feed/detail; audit and restore belong on a separate admin management page.

## Current code and change boundaries
Paths below are relative to `VietQrApplication` (backend), `frontend/frontend-publiclink` (frontend), or the separate `publiclink-deployment` repository.
- News already has `editedAt`, image-only creation, title/body editing, soft-deletion flags, and cursor pagination (10 by default). `NewsPostDomain.delete` currently clears `body`; `detail` still enriches deleted rows. Both must change for recoverable, reason-only deletion.
- `NewsAuthorisation` checks creation roles, but edit/delete lack equivalent downstream checks; guideline creation currently accepts the broad author guard. Tighten these without changing public vote/share permissions.
- The gateway already strips inbound `X-User-ID` and `X-User-Roles` and repopulates them from a validated JWT. Use that current chain; do not introduce a username-to-role lookup per action.
- Comments currently use `CommentUploadAccumulator` / `CommentAttachmentPolicy`: at most 3 files and 1,000,000 combined raw bytes. Preserve these rules and product discussion placement/behavior.
- Key backend files: `news-app/.../controller/{NewsAuthorisation,NewsWriteController,NewsAdminController,PublicNewsController}.java`, `domain/NewsPostDomain.java`, `core/service/CoreNewsService.java`, `repository/NewsPostRepository.java`, `entity/NewsPostEntity.java`; corresponding comment domain/service/controller/DTO files. Java package roots are `src/main/java/com/qrpublic/apartment/{news,comment}`.

## Permissions before business logic
- Add route-level authorization filters to news/comment before body decoding or upload consumption, plus service/domain policy guards. Missing identity is 401; missing/insufficient roles is 403. Resolve only validated gateway identity, never author/roles from a request body or anonymous vote/device identity.
- Create NEWS: author role. Create GUIDELINE: admin only. Edit: author role plus ownership, or admin override. Delete: same plus the poster 12-hour cutoff. Request moderation, audit collections, restore, and comment moderation: admin only.
- After the coarse role gate, check ownership before staging edit media; recheck ownership, lifecycle, cutoff, and expected version in the mutation transaction. Return capabilities (`canEdit`, `canDelete`, `canRequestModeration`, `canRestore`, deadline/server time) separately from public vote identity.
- Gateway `SecurityConfig.java`: retain existing news/admin/author matchers; add admin-only `/comment/api/v1/admin/**`; explicitly deny `/news/internal/**` and `/publiclink/internal/**` before public rules. Keep public reading/voting/sharing unchanged.
- Internal delivery/status/count calls use `X-Service-ID` plus `X-Service-Key`, with a per-caller environment-configured secret and endpoint allowlist, constant-time comparison, and fail-closed missing configuration. Secrets never reach the browser or logs; non-loopback traffic uses a protected private network/TLS. Downstream browser-facing routes remain reachable only through the trusted gateway. Close the identity-free internal comment-delete bypass (retire its mapping and use the audited admin endpoint). Migrate existing internal count callers together when protecting that endpoint.
- Use structured error codes/bodies for authorization, expired windows, pending-request conflicts, deleted targets, stale versions, invalid uploads, and dependency unavailability; do not drop the reason in the current Result-to-response converters.

## Post CRUD, deletion reason, and restoration
- Reuse NEWS create and PUT/DELETE routes; accept multipart edits as well as the existing JSON title/body format. Admins may use the same mutations for other authors; type conversion NEWS/GUIDELINE is not introduced.
- Require `expectedVersion` in each edit/delete/restore/request JSON body or multipart metadata. DELETE uses a JSON `{reason,expectedVersion}` body; restore adds `deletionGeneration`. Expose the current version on live DTOs and admin management rows. Return 409 for stale state and 428 for a missing version; old bundles need the coordinated frontend release for writes. A legacy JSON edit preserves media unless an explicit media change is supplied.
- Actual title/body/media membership/order changes set `editedAt`, `lastEditedBy`, and increment `contentRevision`; no-op saves do not fulfill requests or change the last-edit timestamp. Display created and last-edited datetime, not just an “edited” label.
- Replace native confirm with a reason textbox dialog. Prefill “This post was deleted because it was inappropriate.” and, for comments, “This comment was deleted because it was inappropriate.” Both have Vietnamese translations. Require a nonblank trimmed reason, maximum 2,000 characters; default reason code is `INAPPROPRIATE`, custom reasons are plain text.
- Poster DELETE allowed only when `now < createdAt + 12h`; editing/restoring never resets `createdAt`. Admins may delete at any age. Both owner/admin deletions retain post content and media for restore; original author identity is unchanged by an admin edit.
- Record `deletedAt`, `deletedBy`, actor kind, reason/code, and deletion generation. Repeated DELETE is idempotent and must not reset the reason, deletion clock, or restoration window.
- Remove deleted posts from feed/guideline queries. A direct public link returns HTTP 200 with a minimal tombstone: `{uuid,type,deleted,deletionReason,deletionReasonCode,deletedAt,restoreUntil}`; omit title/body/media, author details, votes and comments. Unknown UUID remains 404. Render the stored reason with a back-to-news action.
- Restore via `POST /news/api/v1/admin/posts/{uuid}/restore` only while deleted and `now < deletedAt + 24h`, verifying expected version/generation under lock. Restore content/current media and the original URL/order; keep all audit history, terminal requests, and independently moderated comments unchanged.
- Do not hard-delete retained media/posts at 24 hours: that is the restoration eligibility limit, not a purge instruction. Legacy deleted rows with erased body or unknown deletion time remain unrestorable; never fabricate historical content or assign them a fresh restore window.

## Moderation requests and automatic enforcement
- Admin request dialog: EDIT or DELETE, instructions/reason, explicit future deadline via MUI DateTimePicker, and a clear automatic-deletion warning. Convert the displayed local datetime/timezone to an ISO UTC instant. No default deadline is silently submitted.
- `POST /news/api/v1/admin/posts/{uuid}/moderation-requests` takes `{action,reason,deadlineAt,expectedVersion,idempotencyKey}`. Scope the unique key to the caller: replaying the same key/payload returns the original request; reusing it for a different payload is 409. Allow one pending request per live post; a second pending request returns 409. Request cancellation/deadline editing is outside this iteration.
- Store request UUID, post/author/admin identities, action, reason, creation/deadline instants, baseline content revision, status, completion actor/time, and an idempotency key for retried creation.
- States: `PENDING`, `FULFILLED_EDIT`, `FULFILLED_DELETE`, `TERMINATED_BY_DELETE`, `AUTO_DELETED`. Events retain the actual action and actor; deleting a post to terminate an EDIT request must not be logged as a successful edit.
- EDIT fulfillment requires an actual post change by the original author after request creation and before deadline; a media-only change counts. An admin edit of another author's post and a no-op edit do not count. An administrator who is also the original author counts as that poster when editing their own post.
- DELETE fulfillment requires the poster's permitted deletion before the deadline and within 12 hours of original creation. After 12 hours, hide/disable the poster Delete action and explain that admin/system action is required. An admin deletion records administrative termination instead of poster compliance.
- At `now >= deadlineAt`, an unresolved request always causes a soft-delete with SYSTEM actor and `MODERATION_DEADLINE_MISSED`, including the original request reason. Delivery failure or popup dismissal does not suspend the deadline. Show these consequences to admins before confirmation.
- Add a scheduled worker in news-app: every 60 seconds select at most 100 due candidates using `(status,deadlineAt,id)`; process short transactions individually and continue batches. Persisted pending state survives restarts. Multiple workers must not produce duplicate deletions or audit events.
- All edits/deletes/requests/restores/workers lock POST then REQUEST in the same order and recheck state. Use database UTC for the authoritative decision instant through a testable time provider; record millisecond precision.
- Authorized late edits cannot evade enforcement when the worker is delayed: materialize overdue deletion transactionally, commit that outcome, then return a conflict/tombstone. Do not roll it back by throwing inside the transaction. Authentication/ownership rejection happens before this business logic.
- Completion or deletion terminalizes the pending request. Restore never reopens it; stale queued work rechecks status/generation so it cannot immediately delete the restored post. Record both due time and actual worker execution time in the log.

## Database migrations and audit
- Add, never rewrite, Liquibase changesets: `news-app/src/main/resources/db/changelog/changeset-002-news-moderation-media.sql` and `comment-app/.../changeset-002-comment-moderation.sql`, registered in their own masters (use next free identifiers if concurrent migrations land).
- Extend `news_post` with version, content revision, last-edit actor, deletion fields/generation. Keep content revision independent from vote/share counters; lock all content/lifecycle writes and avoid stale whole-entity saves overwriting counters.
- Add `news_moderation_request`, `news_post_event` (append-only, including CRUD/restore/request/fulfillment/deadline actor/time), and `news_outbox`. Enforce one pending request per post with a unique nullable active-post key in addition to locking; index author/status/deadline and event post/time.
- Replace fragmented per-repository transactions with one transactional mutation orchestrator: post/media metadata, request state, event, and outbox commit together. Files/network work must not hold database row locks.
- Create generalized `news_media`, copying existing `news_image` UUIDs/storage keys/ordinals/metadata without moving bytes. Verify migrated row counts; existing data defaults to IMAGE. Add kind and inactive/removal metadata for safe edits; keep physical filenames immutable.
- Comment rows gain version and deletion reason/code/time/actor; add append-only comment moderation events. Serialize owner-edit/delete and admin-delete on the same comment row so a stale edit cannot revive a deleted message. Keep the existing parent/root graph and author deletion semantics. Historical deleted comments without a reason use the existing generic placeholder, not a fabricated misconduct allegation.
- Publiclink's next migration adds a durable moderation-delivery receipt and independent channel jobs; chat's next migration adds nullable unique `sourceEventId` for system-message deduplication. Each service owns its schema; no cross-database FKs/queries.

## Editable images, videos, and files
- Generalize existing news image storage/DTO/controller classes; reuse `NewsImageCollage` for the image subset and add video/file rendering. New contract: `media[]` with UUID, IMAGE/VIDEO/FILE, filename, MIME, size, ordinal, dimensions where applicable, and URL; retain image-only `images[]` during client transition.
- Initial configurable limits: four attachments total, at most one video; existing raster types PNG/JPEG/WebP/GIF up to 8 MiB each; MP4/WebM up to 50 MiB; PDF/TXT/CSV/DOCX/XLSX/PPTX up to 10 MiB; maximum combined retained/new media size 64 MiB. These are news defaults, not changes to comment limits.
- Use bounded streaming multipart ingestion into staging files, with part/metadata/count/byte limits enforced while reading. Verify actual format/container and declared extension/MIME; bounded OOXML inspection rejects macro/script payloads and ZIP bombs. No SVG/HTML/executables or arbitrary archives. Format validation is not a malware-scanning guarantee.
- Edit payload carries title/body, expectedVersion, retained media UUIDs in display order and new uploads in their append order. Omitted media specification preserves existing media; explicit empty retention removes all old media. Reject duplicate/foreign UUIDs; final retained/new limits apply again inside the transaction.
- Removing an image and adding a video/file is supported; a stored asset's kind/bytes never mutate. New invalid files leave the old post untouched. Stage/validate before the locked transaction, promote before metadata commit, compensate errors/cancellation, and recover expired orphan staging files without deleting referenced data.
- `GET /news/api/v1/public/media/{uuid}` serves active media; retain `/image/{uuid}` as an alias for existing image URLs with identical visibility checks. Check live parent and current membership for GET/HEAD/range before streaming; deleted or detached assets cannot be fetched directly.
- Video playback uses bounded range streaming (206/416), `controls`, `playsInline`, and no autoplay; no full-file byte arrays or transcoding. Use supported browser formats and a localized playback/download fallback when a codec is unsupported.
- Documents download with Content-Disposition attachment and `nosniff`; only vetted raster/video types display inline. Use deletion-aware `no-store` responses rather than immutable public cache headers (already downloaded copies cannot be recalled). Retain current post media for restoration.
- On the collapsed feed card, render only the first image thumbnail plus media-count chips; do NOT mount `<video>` players, the full image collage, or file rows until the reader expands the card. This keeps the 20-post page's initial render/DOM cost low even when posts carry video and multiple files.

## Backend pagination and frontend-only search
- `GET /news/api/v1/public/posts?page=1&size=20&sort=new|top`: page is 1-based, default/fixed size 20; reject invalid pages/sorts or a different explicit size. Response includes `posts`, page/size, totalElements/totalPages and the existing guideline band.
- Query `PageRequest.of(page - 1, 20)` with deleted=false, NEWS type and stable `(createdAt DESC,id DESC)` or `(score DESC,id DESC)` ordering. Run matching COUNT and bounded enrichment only for that page; never load every post to slice in memory.
- Keep at most five live pinned guidelines separately on page one, outside the 20 NEWS posts/totals. The management page can list all guidelines with the same paginated mechanics.
- Preserve legacy requests containing `cursor` or `limit` without `page` temporarily, capped at 20 (including old first-page `limit=10` calls), while the new SPA uses numbered pages. Reject requests mixing cursor/limit and page/size modes; do not accumulate pages into one long list.
- Search uses JavaScript normalization and substring matching on title/body of the loaded 20 posts (and the loaded pinned band only). Normalize case/Unicode accents/đ consistently; label “Search current page.” No server search and no automatic fetch of additional pages.
- Retain query across page changes; filtered counts never replace backend totals. After creation reload page one instead of prepending a 21st post. After deletion reload the page and step back if its last row vanished. Cancel/ignore stale requests when page/sort/account changes.
- Keep the feed card's existing clamped-body behavior and add an explicit per-card "More" button (`news.more` / `news.less` locale keys, both locales) that expands that card only: it reveals the full title/body and mounts the heavy media (image grid, video players, file rows) lazily. This is the rendering-workload control the user asked to preserve — numbered pagination caps the page at 20 cards, and "More" keeps each unexpanded card cheap (title + 3-line clamp + first thumbnail + vote/comment/share counts). Tapping "More" must `stopPropagation` so it does not trigger the card's navigate-to-detail action; the detail page renders everything unclamped. Do not add a second scroll/observer listener; drive this with the existing `variant === "feed"` branch and per-card local state.

## Request delivery and poster popup
- In the same transaction that creates a moderation request, persist an outbox event. Deliver through new service-authenticated `POST /publiclink/internal/v1/news-moderation/deliver`; receiver atomically deduplicates, calls `CoreNotificationService.notifyUsernames` with `referenceType=NEWS_MODERATION`, and persists chat/email jobs.
- Reuse publiclink's local business-user email, not the user-service password-bearing lookup response. Blank/unavailable contact yields `SKIPPED_NO_CONTACT`; do not invent an address or expose email to news readers.
- Chat uses existing `/chat/internal/v1/chat/system-message`, extended with optional stable `sourceEventId` (request UUID + channel) and durable uniqueness. Preserve old callers; retried requests return the existing message receipt, and delivery clients must not swallow failures.
- Email uses existing publiclink JavaMailSender with escaped/plain text action/reason/deadline and a configured public `/news/{uuid}?moderationRequest=...` URL. SMTP acceptance is recorded separately from receipt; exactly-once email is not guaranteed after ambiguous send failures.
- The news outbox and channel jobs retry independently using durable leases and exponential backoff (30 seconds, capped at 30 minutes; ten failed attempts mark FAILED for operator attention). No failure blocks the other channels or the deadline worker. Log status/attempts/last error without secrets. News admin APIs batch-query `POST /publiclink/internal/v1/news-moderation/delivery-status` by at most 100 request UUIDs; the management page refreshes every 60 seconds while visible. Status-fetch failure displays UNKNOWN, never success. Include these states in the request log; delivery tracking is not a prerequisite for deadline execution.
- Add `GET /news/api/v1/me/moderation-requests?page=1&size=20`, authenticated and scoped to the caller even if writer permission was removed; sort pending requests by deadline/ID. Never derive this inbox from the current public feed page.
- On entering `/news` or `/news/:uuid`, show one dialog listing pending requests with actions/reason/deadline; paginate more than 20 rather than fetching all. Recheck every 60 seconds while visible and after own mutations. Dismiss for that visit only; dismissal/read acknowledgement is not compliance.
- NotificationBell/chat/email links lead back to the same news actions. Popup buttons honor server capabilities and the 12-hour limit. Keep a visible warning if a request is pending after that limit or after writer privileges are lost.

## Admin management and frontend integration
- Update `src/page/{NewsPage,NewsPostPage}.js`, `src/components/news/{NewsPostCard,NewsComposerDialog}.js`, `src/api/newsApi.js`, and `src/components/comment/{CommentItem,CommentSection}.js` / `src/api/commentApi.js`.
- Add reusable post actions, delete-reason, moderation-request, pending-request, and media-preview components under `src/components/news/`. Display authorized controls on both feed cards and detail; stop event propagation so edit/delete/media clicks do not navigate the card.
- Add `src/page/AdminNewsManagementPage.js`, route `/admin/news` and a news-page “Manage posts” action. Gate using both `ADMIN_ROLES` in `src/App.js`, not the existing ADMIN-only parent group.
- Admin API collections: `GET /news/api/v1/admin/posts` (live/deleted/type/author filters), `/moderation-requests` (action/status/actor filters), and `/posts/{uuid}/events`, all server-paginated at 20. Include posts deleted without a prior request so every eligible post can be restored.
- Management displays last edit, request reason/deadline/status, poster/admin/system actions, delivery attempts/outcomes, deletion time, and restore deadline. “Open post” goes to news detail; restore confirmation is the management-only exception. Audit records remain after restoration.
- Comment admin action: `POST /comment/api/v1/admin/comments/{uuid}/delete` with reason and current state/version. Role guard first; restrict the new moderation permission to POST/GUIDELINE threads. Deleted comment reason replaces text in place, children remain visible, attachments hidden and downloads denied; no comment restoration feature is added.
- For deleted news posts, protect news-target comment lists/replies/creation/editing/downloads through new service-authenticated `POST /news/internal/v1/targets/status` (batch <=100, no count enrichment or recursive comment lookup). Verify type+UUID and fail closed with 503 on unavailable verification. Admin audit/moderation retains its privileged path; PRODUCT comments are independent. Restore exposes surviving comments, never independently deleted ones.
- Use MUI/sx and existing inline icons only. All labels/reason defaults/status/error messages go into both en/vi locales. Date/time DD/MM/YYYY HH:mm; responsive controls, 44px touch targets, keyboard paths, viewport-clamped dialogs, safe areas, and nested-scroll containment per the current UI rules. Keep drafts open on failure and close only after a confirmed save.

## Validation and rollout
- Backend: role denials before decoding/upload/service invocation; spoofed gateway headers; writer-owner/admin matrix; exact 12h/24h/deadline boundaries; no-op vs media-only vs admin/owner edit; strict delete cutoff despite request; legacy restore denial; redacted direct links and hidden media/comments.
- Transaction/concurrency: edit/deadline race, delayed worker versus late edit, repeated delete/restore, duplicate request retries, multiple workers/restart recovery, generation checks, unchanged original creation time, atomic audit/outbox, filesystem failure/cleanup. Use controlled time, not sleeps.
- Media: foreign retained UUIDs, replacement/add/remove/order, rollback, malformed formats, aggregate size/part limits, download headers and video 206/416. Pagination: 0/1/20/21/40/41 NEWS rows, stable ties, bounded query/enrichment, no deleted rows, pinned separation.
- Delivery: durable notification/chat dedupe, missing email, retry/lease recovery, one channel failing while others succeed, unknown SMTP outcome, popup dismissal not fulfilling, more than 20 requests, access after author role removal.
- Frontend: feed/detail actions for both admin roles and poster, confirmation reason/defaults, last edit display, deleted direct-link tombstone, restore expiry, local-search scope and page navigation, media editing, responsive/keyboard dialogs, unchanged product comments. Extend existing news/comment suites and add management/dialog coverage; collect window error events for handler regressions.
- Feed-card "More": assert a collapsed feed card renders clamped body + first thumbnail only (no `<video>`/collage/file DOM), tapping "More" expands that card, mounts heavy media and swaps to "Less", and `stopPropagation` prevents the navigate-to-detail action; the detail variant renders unclamped without a More toggle.
- Run `mvn -pl news-app,comment-app,apiGateway,publiclink-app,chat-app -am test`, including H2 migration tests; run real MySQL/MariaDB migration/locking tests before release. H2 does not prove production concurrency behavior.
- Run focused then full CRA/Jest suites with zero skips, ESLint 8 across `src`, flattened en/vi key parity, and `CI=true GENERATE_SOURCEMAP=false` production build with isolated BUILD_PATH. Report pre-existing failures/warnings explicitly rather than bypassing strict checks; leave tracked `build/` untouched.
- Deployment changes are in `publiclink-deployment/deploy/publiclink.env.example`, relevant nginx configs and service templates, not obsolete backend copies. Configure service credentials/URLs, persistent media storage/backup, worker settings, and a 65 MiB HTTP body ceiling only for news create/edit routes (64 MiB media plus framing); do not widen comment limits or change shared SMTP defaults.
- Back up schemas and files; apply additive migrations and protected receiving endpoints first, then coordinated news/comment/gateway/SPA releases. Preserve image URL aliases and bounded legacy feed reads. Restarts/provisioning/deployment and changes outside authorized workspace roots require the appropriate execution approval; none are performed in this planning phase.

## Historical baseline — original comment-module design
The remainder is preserved for historical context only, not a second implementation instruction. The active uplift above and current code take precedence (notably news already exists, roles are forwarded, comment limits changed, and product discussion now covers all product types at the page end).

## Summary

A new `comment-app` module in `VietQrApplication`, built exactly on the chat-app template: Spring WebFlux controllers over blocking JPA (`Mono.fromCallable` + `boundedElastic`), its own database `comment_schema` owned solely by its own Liquibase changelog, local-disk attachments with random storage keys, and gateway routing under the `/comment` prefix. Reads are public (anonymous buyers on sale links); writes require a JWT and take identity only from the gateway-forwarded `X-User-ID` header. The frontend gets one reusable `CommentSection` component, first mounted on `PublinkPage` for PRODUCT targets; future POST/GUIDELINE pages just mount it with different props.

## Target model (loose coupling, no cross-DB FKs)

- `target_type` enum: `PRODUCT` (existing feature), `POST`, `GUIDELINE` (future). `target_id` is a string; for PRODUCT it is `ProductDTO.productId` as a string.
- comment-app never validates that the target exists — same trust model chat-app uses. If validation is ever wanted, add an internal endpoint on publiclink-app later.

## Database: comment_schema (own Liquibase changelog)

`db/changelog/db.changelog-master.xml` with changeset 001 creating three tables:

**comment**
| column | notes |
|---|---|
| id BIGINT PK auto | |
| uuid VARCHAR(36) unique | public reference |
| target_type VARCHAR(20), target_id VARCHAR(64) | idx (target_type, target_id, root_id, last_activity_at) |
| parent_id BIGINT NULL | direct parent (any depth, FK self-ref) |
| root_id BIGINT NOT NULL | self for root comments; denormalized so thread queries are single-table |
| author_username VARCHAR(100) NOT NULL | from X-User-ID |
| author_display_name VARCHAR(255) | snapshot at write time (see Author snapshot) |
| content TEXT NOT NULL | max length property-checked, default 5000 |
| deleted TINYINT default 0 | soft delete keeps the tree intact |
| edited_at TIMESTAMP NULL | shows "(edited)" in UI |
| created_at TIMESTAMP | immutable |
| last_activity_at TIMESTAMP | on ROOT rows only: max(created_at) of the whole tree; the bump key |

**comment_attachment**
| column | notes |
|---|---|
| id PK, comment_id FK | |
| uuid VARCHAR(36) unique | used in download URL |
| kind VARCHAR(10) | IMAGE / FILE |
| file_name, mime_type, size_bytes | display metadata |
| storage_key VARCHAR(255) | random UUID + extension on local disk |

**comment_author_avatar** (server-side cache, not per-comment data)
| column | notes |
|---|---|
| username PK | |
| data_url MEDIUMTEXT | base64 avatar copied from the user service |
| fetched_at TIMESTAMP | refreshed at most once per hour per author |

Ordering rule implementing "newer higher; a reply lifts the whole tree": root comments are paged by `last_activity_at DESC`; posting a reply sets `last_activity_at = now()` on its root ancestor only. Replies inside a thread are returned `created_at ASC` (chat-like); the newest root activity is what surfaces the tree.

## Backend: comment-app module

New Maven module registered in root `pom.xml` `<modules>`; `pom.xml` cloned from chat-app minus web-push/BouncyCastle (webflux, data-jpa, liquibase, mysql-connector-j, validation, lombok, test deps). Package `com.qrpublic.apartment.comment`.

`application.properties`:
- `spring.webflux.base-path=/comment`, `server.port=${COMMENT_SERVER_PORT:9091}`, `server.address=${SERVER_ADDRESS:127.0.0.1}`
- `COMMENT_DB_URL / COMMENT_DB_USERNAME / COMMENT_DB_PASSWORD` per-profile exactly like `CHAT_DB_*` (dev: root@localhost; qa: dedicated newuser account — NOT newuser02/03, to stay clear of their hourly quotas; prod: MariaDBDialect override like chat-app)
- `comment.upload-dir=${COMMENT_UPLOAD_DIR:}`, `comment.max-image-bytes=5242880`, `comment.max-file-bytes=10485760`, `comment.max-attachments=4`, `comment.max-content-length=5000`
- `comment.user-service-url=${USER_SERVICE_URL:http://127.0.0.1:8082}`, `comment.publiclink-service-url=${PUBLICLINK_SERVICE_URL:http://localhost:9080}`

Layering mirrors chat-app: `controller/` → `service/` (template + ProcessCallback + Result) → `domain/` → `core/service` + `core/model` + `repository/` + `entity/`.

### HTTP API (path-split so gateway security is unambiguous)

Public reads (permit-all at gateway):
- `GET /comment/api/v1/public/comments?targetType=&targetId=&cursor=&limit=20` → root page: each root carries `replyCount`, `previewReplies` (first 2), `attachments`, author fields; cursor = last row's `last_activity_at`+`id`
- `GET /comment/api/v1/public/comments/{uuid}/replies?afterId=&limit=50` → thread replies ASC
- `GET /comment/api/v1/public/avatar/{username}` → cached author avatar data URL (404 when none; frontend falls back to initials)
- `GET /comment/api/v1/public/attachment/{uuid}` → byte-streaming download with stored mime type

Authenticated writes (JWT required, identity ONLY from `X-User-ID`; a body-supplied author is never trusted):
- `POST /comment/api/v1/write/comments` — multipart: `content`, `targetType`, `targetId`, optional `parentUuid`, 0..4 `files` (FilePart read with an early cap-abort, same as `ChatAttachmentHttp.readCapped`). Creates the comment + attachments in one transaction; if it is a reply, bumps the root's `last_activity_at`.
- `PUT /comment/api/v1/write/comments/{uuid}` — author-only content edit (attachments are immutable; edit sets `edited_at`)
- `DELETE /comment/api/v1/write/comments/{uuid}` — author-only soft delete; root with live descendants stays as a "deleted" placeholder

Internal (gateway `denyAll`, never public):
- `DELETE /comment/internal/v1/comments/{uuid}` — admin moderation delete

### Author snapshot and avatar

At write time, comment-app resolves the author once (in-memory cached, TTL 1h, best-effort with fallback to username on timeout — same pattern as chat-app's `chat.user-service-url` name resolution):
1. Display name: server-to-server `GET {publiclink}/api/v1/account/self` forwarding the caller's `X-User-ID` header → `publiclink-db.user.name` (the verified single display-name source; admins with no local row fall back to step 2). Fallback: user service `findByUsername` → `user_tbl.full_name`, then username.
2. Avatar: server-to-server `GET {user}/api/v1/user/avatar` with the same forwarded header (that path is permit-all at the gateway for internal callers; the public avatar exposure is the comment-app cache endpoint above, never a new public user-service route). Upsert into `comment_author_avatar`.

Stored on the comment row as `author_display_name` so historical comments keep the name they were posted under.

### Attachment safety

Port chat-app's `ChatAttachmentDomain` rules: extension allow-list (PNG/JPEG/WebP/GIF; PDF/TXT/CSV/Word/Excel/PowerPoint), magic-byte verification, no SVG, random storage key under `comment.upload-dir`, path-traversal-safe resolve, downloads only through the streaming endpoint. One difference from chat: comment attachments are publicly downloadable by uuid (comments are public); uuid unguessability is the capability.

## Gateway changes (apiGateway)

- `GatewayRoutesConfig`: new `@Value("${comment.service.url:http://localhost:9091}")` and route `.route("CommentApplication", r -> routed(r, "/comment/**", commentServiceUrl))` — the existing `routed()` helper already handles the `/apiGateway` base-path rewrite.
- `application.properties`: `comment.service.url=${COMMENT_SERVICE_URL:http://localhost:9091}`.
- `SecurityConfig`, inserted in the correct matcher order:
  - `.pathMatchers("/comment/internal/**").denyAll()` next to the existing `/chat/internal/**` rule
  - `.pathMatchers("/comment/api/v1/public/**").permitAll()` next to the chat public rule
  - writes need no rule: they fall under the existing `anyExchange().authenticated()` catch-all.

## Frontend (frontend-publiclink)

`src/api/commentApi.js` (mirrors `chatApi.js`): base `${config.baseURL}/comment/api/v1`; reads use a plain axios instance (anonymous visitors must work), writes use the JWT-attached client from `src/api/index.js`.

New components in `src/components/comment/`:
- `CommentSection.js` — props `{ targetType, targetId }`; owns paging state, mounts composer + root list + "load more".
- `CommentComposer.js` — multiline TextField (respect theme.js fullWidth default; explicit flex sizing per project convention), paperclip attach with previews and per-file size caps, disabled-with-login-hint for anonymous visitors, submit-then-clear per the standardized dialog/submit pattern.
- `CommentItem.js` — recursive render: `Avatar` loaded from `/public/avatar/{username}` with fallback to existing `util/avatar` `initialsOf`/`colorFromString`, wrapped in a MUI `Tooltip` showing the full display name on hover (the requirement); relative + absolute datetime via the project's dd/mm/yyyy rule; content (with "(edited)" marker); IMAGE thumbnails / FILE rows reusing the `ChatMessageContent` rendering idiom; Reply button opening an inline composer pre-addressed to that comment (deep replies store the true `parentUuid` but render capped at nesting level 3, showing "replying to @name"); Edit/Delete only when `AuthContext` username === `authorUsername`.
- Deleted roots with live replies render as a muted placeholder so the thread stays readable.

Integration: mount `<CommentSection targetType="PRODUCT" targetId={String(product.productId)} />` in `PublinkPage.js` — one thread per product card in `listProduct` (each product keeps its own thread; if the env has a single product it simply appears under that card).

i18n: add `comment.*` keys (title, placeholder, reply, edit, delete, deletedPlaceholder, loadMore, showReplies, attachLimit, loginToComment, edited) to both `src/i18n/locales/en/translation.json` and `vi/translation.json`.

## Ops / deployment artifacts

- `deploy/publiclink.env.example`: `COMMENT_SERVER_PORT=9091`, `COMMENT_DB_URL/USERNAME/PASSWORD`, `COMMENT_UPLOAD_DIR`.
- `deploy/systemd/publiclink-comment.service` cloned from `publiclink-chat.service` (own nologin service account convention noted; actual server user creation is a manual ops step).
- Dev/qa note in the module README section of the plan output: the schema must exist before first start (`CREATE DATABASE comment_schema; GRANT ALL ON comment_schema.* TO '<user>'@'localhost';`) — Liquibase only creates tables.

## Test plan

- Backend unit tests (`comment-app/src/test`): reply bumps root `last_activity_at`; root paging order; author-only edit/delete enforcement (X-User-ID vs author_username, internal admin delete); attachment allow-list + magic-byte rejection; multipart cap abort. Follow existing chat-app test style.
- Build: `mvn -pl comment-app -am package` (root build must still pass with the new module registered).
- Local probe: start comment-app on 9091 + gateway, curl the public list (anonymous 200), write without JWT (401 at gateway), write with JWT (201 + correct author snapshot), reply → verify root moved to top.
- Frontend: RTL test for CommentSection (hook declaration order and MUI-safe assertions per project test conventions); verify anonymous read renders initials-avatar fallback; `npm run build` must not dirty tracked artifacts beyond the intended change.

## Assumptions

- Replies within a thread display oldest-first; only the root ordering is newest/bumped-first (matches "bring all this tree to higher").
- Unlimited storage depth with frontend nesting capped at 3 levels; deep replies keep the true parent link for "replying to @name".
- Attachments are publicly downloadable by unguessable uuid because comment reads are public.
- POST/GUIDELINE targets need no backend change later — only new frontend pages mounting CommentSection.
- QA database user for comment_schema will be a new dedicated account (created manually), avoiding the shared newuser02/03 quota limits.