import { newsApi } from "./index";
import config from "./config";
import { newsVoterHeaders } from "../util/newsVoterId";

/**
 * News service API.
 *
 * All calls go to the news-app service through the gateway's /news namespace
 * (see NEWS_CONTEXT_PATH in api/index.js). Everything a visitor does without an
 * account lives under /api/v1/public/** and is permit-all at the gateway: feed,
 * detail, image reads, counting a share and voting. An anonymous browser is
 * recognised by the X-Device-Id header attached below, which is what lets the
 * server toggle its vote instead of counting every tap — the same header on the
 * reads is what makes its own arrow show as already-selected after a reload.
 *
 * Only authoring needs an account: post/edit/delete live under
 * /api/v1/posts/** and carry the JWT + X-User-ID the axios interceptor attaches;
 * the author is derived server-side ONLY from that header, never from the body.
 * Guideline creation lives under /api/v1/admin/**, which the gateway restricts to
 * the admin authorities.
 */

/** One feed page. sort is "new" | "top"; cursor is the previous nextCursor. */
export const fetchFeed = ({ sort = "new", cursor, limit = 10 } = {}) =>
    newsApi.get("/api/v1/public/posts", {
        params: { sort, cursor: cursor || undefined, limit },
        headers: newsVoterHeaders(),
    });

/** One post with its images, comment count and (for this viewer) myVote. */
export const fetchPost = (uuid) =>
    newsApi.get(`/api/v1/public/posts/${uuid}`, { headers: newsVoterHeaders() });

/**
 * Creates a NEWS post. The body is a FormData (title + body + files); the
 * axios interceptor drops its JSON Content-Type for FormData so the browser
 * writes the multipart boundary.
 */
export const createPost = (formData) => newsApi.post("/api/v1/posts", formData);

/** Creates a GUIDELINE post (admin only — the gateway enforces the role). */
export const createGuideline = (formData) => newsApi.post("/api/v1/admin/posts", formData);

/** Author-only title/body edit; images are immutable once posted. */
export const editPost = (uuid, { title, body }) =>
    newsApi.put(`/api/v1/posts/${uuid}`, { title, body });

/** Author-only soft delete. */
export const deletePost = (uuid) => newsApi.delete(`/api/v1/posts/${uuid}`);

/**
 * One vote click: 1 up, -1 down, 0 clear. Returns the fresh tallies.
 * Public — no account needed — but keyed on the viewer, so the same tap twice
 * clears it exactly like a signed-in one does.
 */
export const votePost = (uuid, vote) =>
    newsApi.post(`/api/v1/public/posts/${uuid}/vote`, { vote }, { headers: newsVoterHeaders() });

/** Counts one share click after the client copied the link. */
export const sharePost = (uuid) => newsApi.post(`/api/v1/public/posts/${uuid}/share`);

/**
 * Absolute URL of a server-supplied /news path (the image url the API
 * returns). Image reads are permit-all at the gateway, so a plain <img src>
 * works — no credential needed. `relative` is already prefixed with /news;
 * callers join it onto the gateway base rather than hand-building a path.
 */
export const newsFileUrl = (relative) => (relative ? `${config.baseURL}${relative}` : "");

/** Shareable absolute link of one post, built from the app's own origin. */
export const postShareUrl = (uuid) => `${window.location.origin}/news/${uuid}`;
