# Disk Media Delivery Improvements

## Decisions and scope
- Keep existing per-service server disks; no object store or new media microservice.
- Move product media out of normal JSON responses and into separately served files.
- Keep news/chat/comment files in their existing directories and improve delivery.
- Retain small avatar and uploaded-QR database storage in this phase; generated QR stays on VietQR.
- **No storage quotas, automatic expiry, scheduled cleanup, or deletion of historical attachments.** Those belong to the separate service.
- This reduces per-upload size, database growth from new product media, and repeated downloads. It does **not** cap total disk usage.

Paths below are relative to the backend `VietQrApplication`, frontend `frontend-publiclink`, or deployment `publiclink-deployment` repository.

## Upload limits
| Feature | Planned policy |
|---|---|
| Comments and replies | Maximum **3 attachments**, combined **≤1,000,000 bytes** |
| Products | Preserve maximum 6 attachments, including at most 1 video; 1,500,000 bytes/image and 5,000,000 bytes/video |
| News/chat | Preserve existing limits and supported types |
| Avatars | Preserve existing 256×256 browser resizing and 400,000-character base64 cap |
| Uploaded QR | Recommended additional safeguard: new uploads ≤1,000,000 decoded bytes, PNG/JPEG/WebP |

The comment limit is **1 MB total, not 1 MB per attachment**. Count actual original file bytes, excluding multipart headers, boundaries, and comment text. No automatic compression or resizing. Previously accepted attachments remain readable.

## 1. Comment limits — first deliverable
### Backend
Update `comment-app`'s `CommentWriteController`, `CommentAttachmentHttp`, `CommentService`, `CommentDomain`, `CommentAttachmentDomain`, and `application.properties`.

- Use one shared policy: `max-attachments=3`, `max-total-attachment-bytes=1000000`; remove conflicting 5/10 MiB comment limits and defaults.
- Preserve existing multipart fields: `targetType`, `targetId`, optional `parentUuid`, optional `content`, and repeated `files`.
- Consume multipart `PartEvent` streams instead of collecting already-buffered `FilePart` objects. Keep a request-local file count and combined byte counter; reject a fourth file or byte 1,000,001 immediately without trusting `Content-Length`.
- Accept metadata before or after files. Bound metadata to 64 KiB combined, headers to 8 KiB/part, and requests to the four unique metadata fields plus three files. Reject duplicate/unknown fields and malformed multipart data; retain the 5,000-character comment limit.
- Release consumed/discarded buffers on completion, rejection, and cancellation. No default multipart disk spooling before the application checks the aggregate limit.
- Revalidate count and combined size in the domain, including direct callers. Validate every file's allow-listed type and signature before writing any persistent attachment.
- Save comment/attachment rows transactionally; handle failed writes without leaving a partial comment. Dispose request-local temporary files on failure; no background cleanup service.
- Return structured error bodies from controller and service paths: count violation `400`, aggregate-size violation `413`, unsupported content `415`, with stable machine-readable codes and limits.
- Fix size formatting so 1,000,000 bytes is not displayed as “0 MB.”

### Frontend
Update `src/components/comment/CommentComposer.js`, error handling in `CommentSection.js`, and both locale JSON files.

- Validate existing selections plus each incoming selection batch. Reject an invalid batch as a whole and retain prior valid selections.
- Show attachment count and combined usage, such as `2/3 · 720 KB / 1 MB` using decimal units.
- Recalculate after removal and validate again before submission; server rejection preserves the draft.
- Apply identically to comments/replies on products, posts, and guidelines. Content-only edits and text-only comments stay supported.
- Keep mobile tap targets and keyboard behavior; manage preview object URLs and callable chip handlers safely.

## 2. Product media — disk storage and reference-based writes
### Storage and schema
Add `ProductMediaAsset` metadata with UUID, request/owner, generated storage key, MIME/media type, byte count, SHA-256, creation time, and READY/BOUND state. Add a nullable asset reference to `Picture` through an additive Liquibase migration.

- Preserve `Picture.data`, `link`, and existing IDs for compatibility.
- Picture removal must not cascade to asset files or asset metadata; lifecycle ownership remains external.
- Use `PUBLICLINK_UPLOAD_DIR`, with generated relative keys and path/symlink containment checks. Never accept client filesystem paths.

### Upload and save contracts
- Add authenticated single-file multipart `POST /publiclink/api/v1/product-media/uploads?requestUuid=...`.
- Create the existing request before uploading. Verify caller ownership, stream to a temporary file, inspect type/signature and size, then atomically finalize the file before recording a READY asset.
- Creation accepts attachment references. Edit entries specify exactly one of retained `pictureId`, newly uploaded `attachmentId`, or compatibility `data`.
- Omitted media means unchanged; an empty list removes all. Validate the entire resulting list, ownership/request scope, asset state, duplicate references, and limits in one transactional binding operation.
- Pass trusted caller identity through creation/update. Verify the edited product belongs to the authorized request; a valid link token alone is insufficient.
- Upload only new files. Preserve successful uploads and the form draft when another upload fails.

Primary backend joints: `CoreProductService`, `SaleSpaceServiceImpl`, `SaleEnvironmentServiceImpl`, `GenerationController`, `RequestServiceImpl`, and product request/response DTOs.

Migrate all frontend writers: `SellerGenerateForm`, `SellerForm`, `CreatePlanForm`, and `ProductEditDialog`. Reuse the supported generator flow for `GenerationPage`; resolve its obsolete endpoint and the older `images` versus current `media` mismatch.

## 3. Product loading — small JSON plus media URLs
- Add opt-in `mediaMode=reference` on sale-space and admin-detail reads. Return stable IDs, URLs, MIME/type and size, with no base64 payload.
- Use repository metadata projections that exclude `Picture.data`; merely hiding it during JSON serialization does not remove database loading costs.
- Public GET/HEAD content URLs under `/publiclink/api/v1/publish/product-media/{pictureId}` require the sale-link token and verify picture → product → request → published environment relationships.
- Preserve existing readability of closed/expired sale pages. Unbound uploads and unpublished products are not exposed publicly.
- Private existing-media previews use an authenticated endpoint issuing five-minute, asset-scoped read-only tickets; refresh expired tickets. Never expose user access JWTs in URLs. New selections use local previews.
- Serve seekable disk resources with HEAD, byte ranges (`206`/`416`), content length, ETag/`304`, and `nosniff`. Authorize before conditional/range handling. Use `private, no-cache` for link-authorized content and `no-store` for private preview tickets.
- Keep blocking database/filesystem setup off WebFlux event-loop threads.

Update `src/util/productMedia.js`, `ProductGallery.js`, `PublinkPage.js`, and `EnvironmentDetailPage.js` to prefer URLs with legacy fallback.

Keep current 15-second managing-view polling, now metadata-only. Stable source URLs prevent playback resets. Lazy-load offscreen images, decode asynchronously, and use fixed-size placeholders. Use a video placeholder in the thumbnail strip; load the video when selected. No video transcoding or generated-thumbnail pipeline in this phase.

## 4. News, chat, comments, avatars, and QR
### Existing disk-backed attachments
- Replace `Files.readAllBytes`/`byte[]` delivery in each service's download model, domain, service and HTTP helper with disk-resource streaming.
- Preserve news/comment public URLs and immutable caching; preserve chat participant authorization and private caching. Add ETag/conditional handling, HEAD, range support, and `nosniff`.
- Require an explicit admin role on the admin chat attachment path; do not expand the change into unrelated chat APIs.
- In `ChatMessageContent.js`, fetch documents only on download click and images near the viewport. Key requests by attachment UUID plus viewer identity, cancel stale requests, and revoke Blob URLs. Preserve news's existing first-image/eager and later-image/lazy behavior.

### Small-media exceptions
- Keep bounded avatars in the database. Fix the current comment/news avatar mismatch: add `/comment/api/v1/public/avatar/{username}/image` returning image bytes; retain the existing JSON endpoint. Update returned avatar URLs, support ETag/revalidation, and reset frontend fallback on source changes.
- A successful upstream avatar removal clears the cached copy; a transient upstream failure retains it.
- Generated payment QR remains external. Keep uploaded QR's current DB/API format; add the proposed 1 MB decoded-size and PNG/JPEG/WebP signature checks on new uploads in `TransferInfoService` and `TransferInfoManager`. Preserve historical values; do not resize QR images automatically.

## 5. Compatibility, deployment, and migration
1. Provision persistent directories and additive schema, then deploy a compatibility backend that supports both legacy inline and reference contracts.
2. Deploy all reference-based frontend readers/writers, then enable disk-backed product writes. Temporarily support old clients with a bounded legacy inline response adapter.
3. Provide a separate operator-invoked backfill with dry-run, bounded batches and resumable checkpoints. Never run it automatically at startup.
4. Copy legacy media to disk, verify checksum/durability, and conditionally associate metadata only if the source row has not changed. Report corrupt records and leave them legacy-readable. Do not fetch arbitrary external legacy URLs.
5. Retain original base64/link values; no clearing or historical deletion in this plan. Migration temporarily duplicates storage, so require headroom before running it. Missing files use preserved base64 where available or an explicit unavailable placeholder.
6. Once disk writes begin, rollback only to a disk-compatible release.

Deployment changes: `setup-server.sh`, `build-and-deploy.sh`, environment examples and Mac QA launch example. Product storage lives on the host running publiclink-app—currently the Mac in QA—not automatically beside the Windows services. Existing media directories remain unchanged. Production/QA require a configured writable persistent root; no temporary-directory fallback.

Reuse the gateway's `/publiclink/**` route; protect uploads/private-ticket issuance and permit only intended public content methods. Preserve range/conditional headers and configure CORS where needed. Nginx must proxy through authorization, never expose a static upload alias; request-size allowances include multipart overhead, not just the 1 MB file budget.

No deployment, live backfill, or restart is performed as part of planning. Restarts remain manual after the release is approved.

## Verification and acceptance
- **Comment boundaries:** zero/text-only, 1–3 files, exactly 1,000,000 bytes accepted, 1,000,001 rejected, four tiny files rejected, mixed file types, incremental selections/removal, root/reply, chunked uploads, direct-domain bypass, no persistent writes on validation failure, and historical attachment readability.
- **Product contracts:** creation/update/admin flows, retained IDs, cross-owner/request rejection, atomic binding, metadata-only SQL/JSON, legacy compatibility, upload retry/cancellation and disk failure.
- **Delivery:** HEAD, range seeking, ETag/304 after authorization, expired private tickets, anonymous public reads, inaccessible private files, safe paths and missing-file placeholders.
- **Migration:** dry-run makes no changes; restart/resume, concurrent edits and corrupt data do not lose originals.
- Use explicitly isolated H2 profiles and temporary media directories—never live databases—for backend tests.
- Run targeted then full frontend Jest suites with zero skipped tests, ESLint 8 with zero errors, EN/VI flattened-key parity, and a CI production build using temporary `BUILD_PATH` outside tracked `build/`.
- Acceptance includes desktop/mobile playback and preview checks, QR readability, attachment rejection messaging, and authenticated/anonymous downloads. No media bytes should be repeatedly transferred by reference-mode sale-page polling.

## Expected outcome
Comments have a strict 3-file/1 MB total limit. Product pages load lightweight JSON followed by independently fetched media, and existing disk-backed services avoid whole-file server buffering. Long-term disk growth remains explicitly owned by the separate storage-management service.