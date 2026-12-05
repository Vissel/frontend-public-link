import config from "./config";
import { newsApi } from "./index";
import { newsVoterHeaders } from "../util/newsVoterId";

/**
 * News service API.
 *
 * All calls go to the news-app service through the gateway's /news namespace
 * (see NEWS_CONTEXT_PATH in api/index.js). Everything a visitor does without an
 * account lives under /api/v1/public/**: feed, detail, media reads, counting a
 * share and voting. An anonymous browser is recognised by the X-Device-Id header
 * attached below; a signed-in one additionally carries the JWT and the gateway
 * forwards the role list, which is what fills in the server-computed capability
 * flags (canEdit / canDelete / canRequestModeration / canRestore).
 *
 * The feed is NUMBERED now: page is 1-based and the size is fixed at 20 by the
 * backend, which rejects anything else. The old cursor/limit shape still works
 * server-side for a browser showing the previous bundle, but nothing here uses
 * it.
 *
 * Writes always send expectedVersion. That is the whole reason a stale tab can
 * no longer overwrite a newer edit or delete a post somebody else already
 * removed: the server answers 409 and the UI reloads instead of insisting.
 */

/** Fixed page size of the numbered feed (the backend refuses any other). */
export const PAGE_SIZE = 20;

/** One numbered feed page. sort is "new" | "top"; page is 1-based. */
export const fetchFeed = ({ sort = "new", page = 1 } = {}) =>
    newsApi.get("/api/v1/public/posts", {
        params: { sort, page, size: PAGE_SIZE },
        headers: newsVoterHeaders(),
    });

/** One post with its media, capabilities, moderation ask and the viewer's vote. */
export const fetchPost = (uuid) =>
    newsApi.get(`/api/v1/public/posts/${uuid}`, { headers: newsVoterHeaders() });

/**
 * Creates a NEWS post. The body is a FormData (title + body + files); the axios
 * interceptor drops its JSON Content-Type for FormData so the browser writes the
 * multipart boundary.
 */
export const createPost = (formData) => newsApi.post("/api/v1/posts", formData);

/** Creates a GUIDELINE post (admin only — the gateway enforces the role). */
export const createGuideline = (formData) => newsApi.post("/api/v1/admin/posts", formData);

/**
 * Edits a post. With files (or an explicit retained-media list) this posts
 * multipart; without them it posts JSON and the server keeps the existing media.
 * `retainedMediaUuids` is the desired order of existing attachments; an empty
 * array removes them all, `undefined` keeps them.
 */
export const editPost = (uuid, { title, body, expectedVersion, retainedMediaUuids, files } = {}) => {
    const hasFiles = Array.isArray(files) && files.length > 0;
    const touchesMedia = hasFiles || Array.isArray(retainedMediaUuids);
    if (!touchesMedia) {
        return newsApi.put(`/api/v1/posts/${uuid}`, { title, body, expectedVersion });
    }
    const form = new FormData();
    form.append("title", title ?? "");
    if (body != null) form.append("body", body);
    form.append("expectedVersion", String(expectedVersion));
    if (Array.isArray(retainedMediaUuids)) {
        form.append("retainedMediaUuids", retainedMediaUuids.join(","));
    }
    (files || []).forEach((file) => form.append("files", file));
    return newsApi.put(`/api/v1/posts/${uuid}`, form);
};

/** Admin edit of any post (same body shape as editPost). */
export const adminEditPost = (uuid, payload) => {
    const { title, body, expectedVersion, retainedMediaUuids, files } = payload || {};
    const hasFiles = Array.isArray(files) && files.length > 0;
    const touchesMedia = hasFiles || Array.isArray(retainedMediaUuids);
    if (!touchesMedia) {
        return newsApi.put(`/api/v1/admin/posts/${uuid}`, { title, body, expectedVersion });
    }
    const form = new FormData();
    form.append("title", title ?? "");
    if (body != null) form.append("body", body);
    form.append("expectedVersion", String(expectedVersion));
    if (Array.isArray(retainedMediaUuids)) {
        form.append("retainedMediaUuids", retainedMediaUuids.join(","));
    }
    (files || []).forEach((file) => form.append("files", file));
    return newsApi.put(`/api/v1/admin/posts/${uuid}`, form);
};

/**
 * Soft delete with a reason. The reason is what the post's direct link will show
 * afterwards; the version is what makes a double-click harmless.
 */
export const deletePost = (uuid, { reason, expectedVersion } = {}) =>
    newsApi.delete(`/api/v1/posts/${uuid}`, { data: { reason, expectedVersion } });

/** Admin delete of any post, at any age. */
export const adminDeletePost = (uuid, { reason, reasonCode, expectedVersion } = {}) =>
    newsApi.delete(`/api/v1/admin/posts/${uuid}`, {
        data: { reason, reasonCode, expectedVersion },
    });

/** Admin restore of a deleted post inside its 24 hour window. */
export const restorePost = (uuid, { deletionGeneration, expectedVersion } = {}) =>
    newsApi.post(`/api/v1/admin/posts/${uuid}/restore`, { deletionGeneration, expectedVersion });

/**
 * An administrator asking the poster to edit or delete before a deadline.
 * `deadlineAt` is an ISO-8601 instant (the dialog converts the local datetime it
 * showed to UTC). When the deadline passes with no action the post is deleted
 * automatically.
 */
export const requestModeration = (uuid, body) =>
    newsApi.post(`/api/v1/admin/posts/${uuid}/moderation-requests`, body);

/** The poster's own open asks (what the news-page popup shows). */
export const fetchMyModerationRequests = ({ page = 1 } = {}) =>
    newsApi.get("/api/v1/me/moderation-requests", { params: { page, size: PAGE_SIZE } });

/** Admin management listing: live, deleted or all posts. */
export const fetchAdminPosts = ({ type, author, deleted = "ALL", page = 1 } = {}) =>
    newsApi.get("/api/v1/admin/posts", {
        params: { type, author, deleted, page, size: PAGE_SIZE },
    });

/** Admin request log with optional status/action filters. */
export const fetchAdminRequests = ({ status, action, page = 1 } = {}) =>
    newsApi.get("/api/v1/admin/moderation-requests", {
        params: { status, action, page, size: PAGE_SIZE },
    });

/** Every ask ever raised against one post. */
export const fetchPostRequests = (uuid) => newsApi.get(`/api/v1/admin/posts/${uuid}/requests`);

/** The append-only audit trail of one post. */
export const fetchPostEvents = (uuid, { page = 1 } = {}) =>
    newsApi.get(`/api/v1/admin/posts/${uuid}/events`, { params: { page, size: PAGE_SIZE } });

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
 * Absolute URL of a server-supplied /news path (the media url the API returns).
 * Media reads are permit-all at the gateway, so a plain <img src> works — no
 * credential needed. `relative` is already prefixed with /news; callers join it
 * onto the gateway base rather than hand-building a path.
 */
export const newsFileUrl = (relative) => (relative ? `${config.baseURL}${relative}` : "");

/** Shareable absolute link of one post, built from the app's own origin. */
export const postShareUrl = (uuid) => `${window.location.origin}/news/${uuid}`;
