/**
 * Helpers for the two faces of a sale environment link.
 *
 * The shareable address is the short link (`/s/<slug>`): seller name, product
 * words and a random suffix, served by the gateway. The in-app page route is
 * `/p/<slug>`. Older rows/payloads may still carry the legacy token URL
 * (`/publink?token=...`) or the bare minted token, and both must keep working.
 */

const SHORT_PREFIX = "/s/";
const PAGE_PREFIX = "/p/";

const shortToPage = (path) => `${PAGE_PREFIX}${path.slice(SHORT_PREFIX.length)}`;

/**
 * Route to render inside the SPA for a link of any supported shape, or null
 * when there is no link at all.
 */
export const salePagePath = (link) => {
    if (!link) {
        return null;
    }
    if (link.startsWith(SHORT_PREFIX)) {
        return shortToPage(link);
    }
    if (/^https?:\/\//i.test(link)) {
        try {
            const url = new URL(link);
            return url.pathname.startsWith(SHORT_PREFIX)
                ? `${shortToPage(url.pathname)}${url.search}`
                : link;
        } catch (e) {
            return link;
        }
    }
    if (link.startsWith("/")) {
        return link;
    }
    return `/publink?token=${encodeURIComponent(link)}`;
};
