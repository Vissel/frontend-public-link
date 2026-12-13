# Short Public Link Design (gateway-mapped slugs)

## Target URL

- Shared link: `https://share-link.top/s/nguyen-van-an-yoga-khoa-3-k9xf2mpq`
- Page URL (address bar after resolution): `https://share-link.top/p/nguyen-van-an-yoga-khoa-3-k9xf2mpq`
- Slug = `slugify(sellerFullName)` + `-` + `slugify(firstProductTitle, ≤4 words)` + `-` + 8-char base62 random code (SecureRandom, ~48 bits).
- Slugify per URL regulation: NFD-normalize to strip Vietnamese diacritics, lowercase, keep only `[a-z0-9]`, single hyphens, each part capped at 40 chars, no leading/trailing hyphens.
- Slug is minted once per `sale_environment` and never changes (re-mint of the JWT on extend/reactivate keeps the same slug) — one stable URL per product link for SEO.
- Old `/publink?token=...` links keep working unchanged (backward compatibility).

## Request flow (gateway owns outside→inside mapping)

1. nginx: new `location ^~ /s/` → gateway with URI preserved.
2. Gateway (`apiGateway`): new route `path("/s/**")` → rewrite to `/publiclink/s/{slug}` → publiclink-app (which runs with `spring.webflux.base-path=/publiclink`).
3. publiclink-app resolver `GET /publiclink/s/{slug}`: look up `sale_environment.slug`, return `302 Location: /p/{slug}` uniformly (valid and invalid alike — no existence oracle for scanners; `Cache-Control: no-store`).
4. `/p/{slug}` hits nginx `location /` → Tomcat SPA → React Router route `/p/:slug` → `PublinkPage` slug mode.
5. `PublinkPage` calls `POST /api/v1/publish/publink` with `slug`; backend resolves slug → env → uses the stored token internally → returns the sale space with the token in the JSON body (held in React state for orders/polling). Token never appears in the URL, browser history, or Referer.

## DB (publiclink-app, Liquibase)

- New `src/main/resources/db/changelog/changeset-053-add-sale-env-slug.sql`, registered in `db.changelog-master.xml`:
  ```sql
  ALTER TABLE sale_environment
    ADD COLUMN slug VARCHAR(160) NULL AFTER public_link,
    ADD UNIQUE KEY uk_sale_env_slug (slug);
  ```
- Data recheck ("recheck the publiclink database data with new mechanism"): one-off idempotent backfill `ApplicationRunner` in publiclink-app:
  - For every `sale_environment` with `slug IS NULL`: mint slug from `request.seller_name` + first `product.product_name` + random code (fallback part `san-pham` / reqUuid-derived code when names are missing).
  - For ACTIVE rows (`state = 1`) with blank `public_link`: re-mint the JWT (owner from `request.seller_name`, expiry `will_ended_at`) so no active link resolves to `/publink?token=`.
  - Idempotent (guarded by `slug IS NULL`), safe to run every startup.

## Backend — publiclink-app

- `entity/SaleEnvironment.java`: add `slug` column (length 160, nullable).
- `repository/SaleEnvironmentRepository.java`: add `Optional<SaleEnvironment> findBySlug(String slug)`.
- New `core/linkBuilder/LinkSlugService.java`: `slugify(String, int maxWords)`, `mintSlug(SaleEnvironment)`, `ensureSlug(...)`, base62 code generator with collision retry (catch DataIntegrityViolation, max 3 attempts).
- `core/linkBuilder/LinkBuilder.java`: add `buildShortLink(String slug)` → `/s/<slug>`; keep `buildPublicLink(token)` as legacy fallback.
- New resolver: `GET /publiclink/s/{slug}` in a small `ShortLinkController` (or `PageController`): `findBySlug` → `302 /p/{slug}` always; `Cache-Control: no-store`.
- `PageController.accessPublicLink` (`POST /api/v1/publish/publink`): accept optional `slug` request param; when present resolve env via `findBySlug` and reuse the existing token-based `SaleSpaceService.getSaleSpace` path internally (validation/expiry logic unchanged).
- `saleenv/impl/SaleSpaceServiceImpl.buildGetSaleSpaceResponse`: set `publicLink` to `buildShortLink(slug)` when slug exists, else token fallback.
- `saleenv/convertor/SaleEnvConvertor.java` (all 3 builders) + `core/service/CoreYogaEnvironmentService.java` + any other raw-token DTO setters (e.g. `SellerServiceImpl` order DTOs): prefer slug-based short link, fallback to `/publink?token=` for legacy rows.
- Slug minting at every env-create/activate point: `domain/environment/EnvironmentTimeAdminDomain.activate`, `saleenv/impl/SaleEnvironmentServiceImpl.createSaleEnvironment` (self-service) and legacy `generateSaleEnvironment(Request)`; extend paths (`EnvironmentTimeAdminDomain.extend`, `SellerServiceImpl`) re-mint the token only and keep the slug.
- `BookingReadService` SQL selects (`se.public_link` in YOGA_SELECT/BADMINTON_SELECT/ORDER_SELECT): also select `se.slug`; `BookingRecordDTO.publicLink` returns `/s/<slug>` when present.

## Gateway — apiGateway

- `gatewayConfig/GatewayRoutesConfig.java`: add route `PublicLinkShort` for `/s/**` → publiclink-app with rewrite `/{basePath}/s/(?<slug>.*)` → `/publiclink/s/${slug}` (mirror the existing `routed()` base-path handling so QA `/apiGateway/s/...` works too).
- `gatewayConfig/SecurityConfig.java`: add `.pathMatchers("/s/**").permitAll()` next to the existing `/publiclink/api/v1/publish/**` permit rule (resolver is read-only; mutations stay behind existing rules).

## Frontend — frontend-publiclink

- `src/App.js`: add route `path="/p/:slug"` rendering `PublinkPage` alongside `/publink`.
- `src/page/PublinkPage.js`:
  - Read `slug` from route params; slug mode calls `POST /api/v1/publish/publink` with `{ slug }` (or `?slug=`), stores the returned token in state for order placement/polling (existing `token` state reused).
  - `buildShareUrl()`: if `saleSpace.publicLink` starts with `/`, return `${window.location.origin}${publicLink}`; otherwise keep the current `?token=` fallback.
- `SaleEnvironmentsTable.js` / `BookingHistory.js`: no change needed — `addHostToHref`/`publinkHref` already handle path-style links (`/s/...`).
- i18n: reuse existing `publink.errors.*` keys for the invalid/ended states; add keys only if a new string appears — keep en/vi key sets exactly equal.

## Deployment — publiclink-deployment

- `deploy/nginx/share-link.top.conf` and `share-link.top.tunnel.conf`: add before `location /`:
  ```nginx
  location ^~ /s/ {
      proxy_pass http://publiclink_gateway;   # no trailing slash: URI stays /s/<slug>
      proxy_http_version 1.1;
      proxy_set_header Connection        "";
      proxy_set_header Host              $host;
      proxy_set_header X-Real-IP         $remote_addr;      # tunnel conf: $publiclink_client_ip
      proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto $scheme;
      proxy_set_header X-Forwarded-Host  $host;
  }
  ```
- `/p/<slug>` needs no nginx change (falls through to the existing SPA `location /`).

## Security notes

- Slug is a capability: 48-bit random suffix, unguessable, unique index; invalid and valid slugs get the same 302 so resolution leaks nothing.
- JWT never enters the URL after this change (no history/referrer/sharing leaks); the token is returned only in the API JSON body to slug holders.
- `/s/**` permit rule covers only the read-only resolver; rate limiting already applies via the gateway filter.

## Test plan

- Backend: unit tests for `LinkSlugService` (diacritics stripping, length caps, code uniqueness retry), resolver 302, slug-based `getSaleSpace` (valid/unknown/ended), convertor short-link preference; run module tests via Maven.
- Frontend: jest tests for `PublinkPage` slug mode and `buildShareUrl` short-link handling; then full suite `npx jest --watchAll=false`, `npx eslint@8 src --ext .js`, and CRA build with `BUILD_PATH=/tmp/pl-build` (do not dirty tracked `build/`).
- Manual QA: create env → copy short link → open → address bar stays `/p/<slug>`; extend/reactivate keeps the same slug; old token URLs still open; invalid slug shows the generic error state.

## Assumptions

- Scope is the buyer-facing public link; the seller auth link (`/link?reqUuid=...&token=...`) stays as-is (optional follow-up).
- The 8-char code plus name/product parts satisfies "shorter link" — final URLs are ~60-90 chars instead of ~300+ char JWTs.
- SEO meta tags (OG/Twitter) would require server-side rendering and are noted as future work; the stable slug URL is the canonical shareable entry.