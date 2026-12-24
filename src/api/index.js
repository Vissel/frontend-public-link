import axios from "axios";
import config from "./config";
import { clearAuthStorage, getStoredAuth, storeAuth } from "../authStorage";
import {
  REFRESH_REQUEST_TIMEOUT_MS,
  acquireRefreshSlot,
  awaitSharedRefresh,
  isClearlyOffline,
  releaseRefreshSlot,
} from "../authCoordinator";

export const CONTEXT_PATH = "/publiclink";
// Zalo chat bridge lives in its own service and its own public namespace, so the
// gateway routes /chat/** to chat-app rather than to publiclink-app.
export const CHAT_CONTEXT_PATH = "/chat";
// Comment service: its own namespace too. Public reads (/comment/api/v1/public/**)
// are permit-all at the gateway; writes (/comment/api/v1/comments/**) carry the JWT
// the interceptor below attaches.
export const COMMENT_CONTEXT_PATH = "/comment";
// News service: same arrangement as comment. Public reads (/news/api/v1/public/**)
// are permit-all; writes (/news/api/v1/posts/**) carry the JWT and guideline
// creation (/news/api/v1/admin/**) is role-restricted at the gateway.
export const NEWS_CONTEXT_PATH = "/news";

const api = axios.create({
  baseURL: config.baseURL,
  withCredentials: true,
  timeout: config.timeout,
  headers: { "ngrok-skip-browser-warning": "true" },
});

const pubApi = axios.create({
  baseURL: `${config.baseURL}${CONTEXT_PATH}`,
  withCredentials: true,
  timeout: config.timeout,
  headers: { "ngrok-skip-browser-warning": "true" },
});

// Chat bridge calls. Public visitor endpoints work without a token; the admin
// console endpoints get the same Authorization header the other instances attach.
const chatApi = axios.create({
  baseURL: `${config.baseURL}${CHAT_CONTEXT_PATH}`,
  withCredentials: true,
  timeout: config.timeout,
  headers: { "ngrok-skip-browser-warning": "true" },
});

// Comment service calls. Anonymous buyers can read a product's discussion;
// posting/editing/deleting rides the same JWT + X-User-ID the other instances attach.
const commentApi = axios.create({
  baseURL: `${config.baseURL}${COMMENT_CONTEXT_PATH}`,
  withCredentials: true,
  timeout: config.timeout,
  headers: { "ngrok-skip-browser-warning": "true" },
});

// News service calls. The feed is public; posting/voting ride the same JWT +
// X-User-ID the other instances attach.
const newsApi = axios.create({
  baseURL: `${config.baseURL}${NEWS_CONTEXT_PATH}`,
  withCredentials: true,
  timeout: config.timeout,
  headers: { "ngrok-skip-browser-warning": "true" },
});

const hasHeader = (headers, name) => {
  if (!headers) {
    return false;
  }
  if (typeof headers.has === "function") {
    return headers.has(name);
  }

  return Object.keys(headers).some((key) => key.toLowerCase() === name.toLowerCase());
};

const setHeader = (headers, name, value) => {
  if (typeof headers.set === "function") {
    headers.set(name, value);
    return;
  }
  headers[name] = value;
};

const removeHeader = (headers, name) => {
  if (!headers) {
    return;
  }
  if (typeof headers.delete === "function") {
    headers.delete(name);
    return;
  }

  Object.keys(headers).forEach((key) => {
    if (key.toLowerCase() === name.toLowerCase()) {
      delete headers[key];
    }
  });
};

// ── Refresh coordination ─────────────────────────────────────────────────────
// Now that every tab of a browser shares one session, the one-use refresh token must
// be rotated by exactly one tab at a time. authCoordinator elects that owner across
// tabs; the module-local promise below is the same-tab fast path so a burst of 401s
// in THIS tab collapses into a single refresh without touching IndexedDB again.
let inFlightRefresh = null;

class TerminalRefreshError extends Error {
  constructor(cause) {
    super("refresh-rejected");
    this.name = "TerminalRefreshError";
    this.cause = cause;
  }
}
// The rotation may or may not have happened server-side (a 5xx after the gateway
// deleted the old token, a timeout, an offline abort). The old token must NOT be
// replayed, so this is distinct from a terminal rejection: credentials stay put and
// recovery is bounded by the claim deadline.
class RefreshUncertainError extends Error {
  constructor(cause) {
    super("refresh-uncertain");
    this.name = "RefreshUncertainError";
    this.cause = cause;
  }
}
// The session this request belonged to was superseded (logout / account switch in any
// tab). Never run this work against the newer account, and never clear that one.
class SessionSupersededError extends Error {
  constructor() {
    super("session-superseded");
    this.name = "SessionSupersededError";
  }
}

const isTerminalRefreshStatus = (status) => status === 401 || status === 403;

/** Ask the gateway to rotate the pair, using the token captured at claim time. */
const postRefresh = async (refreshToken) => {
  const response = await axios.post(
    `${config.baseURL}/api/v1/auth/refresh`,
    { refreshToken },
    { withCredentials: true, timeout: REFRESH_REQUEST_TIMEOUT_MS }
  );
  return response.data;
};

/**
 * Best-effort server-side revocation for the shared session: the gateway's
 * /logout consumes (or blacklists) the refresh token, so an expired session
 * cannot be replayed. Fire-and-forget on purpose - local sign-out must never
 * wait on the network, and a dead token must not block it.
 */
const revokeSessionOnServer = () => {
  const { refreshToken } = getStoredAuth();
  if (!refreshToken) {
    return;
  }
  axios
    .post(
      `${config.baseURL}/api/v1/auth/logout`,
      { refreshToken },
      { withCredentials: true, timeout: config.timeout }
    )
    .catch(() => {
      /* best-effort: local sign-out proceeds regardless */
    });
};

/**
 * Publish a refreshed pair, but only for the generation we captured it for. A logout
 * or account switch during the in-flight request bumps the generation, and writing
 * this now-stale pair back would resurrect the outgoing session over the new one.
 */
const publishRefreshed = (data, captured) => {
  const live = getStoredAuth();
  if (live.generation !== captured.generation || live.status !== "authenticated") {
    return null;
  }
  // Every role, not just the first: a refresh is how a newly granted WRITER reaches
  // the browser without a logout, and keeping only roles[0] would leave the UI
  // showing the pre-change capability set until the session was rebuilt.
  const roles = Array.isArray(data.roles) && data.roles.length ? data.roles : captured.roles;
  storeAuth(
    {
      token: data.accessToken,
      refreshToken: data.refreshToken,
      roles,
      userRole: roles?.[0] || captured.userRole || "",
      username: data.username || captured.username || "",
      expiresAt: data.expiresAt ? new Date(data.expiresAt).getTime() : 0,
    },
    { bump: "revision" }
  );
  return getStoredAuth();
};

/**
 * Refresh the shared token, coordinating across every tab so only one rotation runs.
 *
 * @param originGeneration generation of the UI/request that triggered the refresh; a
 *        mismatch means it belongs to a superseded session and must not proceed.
 */
const refreshAuthToken = async (originGeneration) => {
  const start = getStoredAuth();
  if (!start.refreshToken) {
    throw new RefreshUncertainError(new Error("No refresh token available"));
  }
  if (originGeneration != null && start.generation !== originGeneration) {
    throw new SessionSupersededError();
  }

  // Same-tab fast path: reuse the refresh already running for this exact pair.
  if (
    inFlightRefresh &&
    inFlightRefresh.generation === start.generation &&
    inFlightRefresh.revision === start.revision
  ) {
    return inFlightRefresh.promise;
  }

  const slot = await acquireRefreshSlot(start);

  // Another tab owns the rotation for this generation - wait and adopt its result
  // instead of consuming the one-use token a second time.
  if (slot.role === "waiter") {
    const outcome = await awaitSharedRefresh(start, slot.claim.deadline);
    if (outcome.outcome === "advanced" || outcome.outcome === "changed") {
      const live = outcome.live;
      if (live.generation !== start.generation) throw new SessionSupersededError();
      if (live.isAuthenticated && live.token) return live.token;
      throw new TerminalRefreshError(new Error("Session ended during refresh"));
    }
    // Owner never published: force re-auth only if this exact pair is still current.
    throw new RefreshUncertainError(new Error("Refresh owner did not complete"));
  }

  const promise = (async () => {
    try {
      // Re-read under ownership: a peer may have advanced the revision between our
      // first read and acquiring the claim; adopt it rather than rotate again.
      const preLive = getStoredAuth();
      if (preLive.generation !== start.generation) throw new SessionSupersededError();
      if (preLive.revision > start.revision && preLive.token) return preLive.token;
      if (isClearlyOffline()) throw new RefreshUncertainError(new Error("offline"));

      let data;
      try {
        data = await postRefresh(start.refreshToken);
      } catch (err) {
        const status = err?.response?.status;
        if (isTerminalRefreshStatus(status)) throw new TerminalRefreshError(err);
        throw new RefreshUncertainError(err);
      }

      const published = publishRefreshed(data, start);
      if (!published) throw new SessionSupersededError();
      return published.token;
    } finally {
      if (slot.role === "owner") {
        releaseRefreshSlot(slot.claim.tabId, slot.claim.attemptId);
      }
      if (inFlightRefresh && inFlightRefresh.promise === promise) {
        inFlightRefresh = null;
      }
    }
  })();

  inFlightRefresh = { generation: start.generation, revision: start.revision, promise };
  return promise;
};

// ── Shared 401 → refresh handler ─────────────────────────────────────────────
const createResponseErrorHandler = (instance) => {
  return async (error) => {
    const originalRequest = error.config || {};

    // A failed sign-in is a verdict on the submitted credentials, not an expired
    // session. Running the refresh/clear path here would bump the storage
    // generation, remount the whole app subtree (AccountBoundary) and wipe the
    // login form - including the error message it just set. Leave the 401 to the
    // login page.
    const isLoginAttempt = Boolean(originalRequest.url?.includes("/api/v1/auth/basic"));

    // Only attempt refresh when:
    // - 401 received
    // - not already retried
    // - not the refresh endpoint itself (avoid infinite loop)
    // - not a login attempt
    // - a refresh token exists in storage
    if (
      error?.response?.status === 401 &&
      !isLoginAttempt &&
      !originalRequest._retry &&
      !originalRequest.url?.includes("/api/v1/auth/refresh") &&
      getStoredAuth().refreshToken
    ) {
      const originGeneration = originalRequest._authGeneration;
      const originRevision = originalRequest._authRevision;
      const live = getStoredAuth();

      // A request issued by a superseded account must not be replayed as the current
      // one; drop it and leave the live session untouched.
      if (originGeneration != null && live.generation !== originGeneration) {
        return Promise.reject(new SessionSupersededError());
      }

      // A peer refresh already advanced this generation - adopt its token, no new call.
      if (
        originGeneration != null &&
        live.revision > (originRevision ?? -1) &&
        live.token
      ) {
        originalRequest._retry = true;
        originalRequest.headers = originalRequest.headers || {};
        originalRequest.headers.Authorization = `Bearer ${live.token}`;
        return instance(originalRequest);
      }

      try {
        const newToken = await refreshAuthToken(originGeneration);
        originalRequest._retry = true;
        originalRequest.headers = originalRequest.headers || {};
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return instance(originalRequest);
      } catch (refreshError) {
        // Clear only on a genuine terminal rejection of the CURRENT generation.
        if (refreshError instanceof TerminalRefreshError) {
          if (
            originGeneration == null ||
            getStoredAuth().generation === originGeneration
          ) {
            // The session is over server-side (idle timeout, revocation):
            // revoke what is left of it, then sign out locally.
            revokeSessionOnServer();
            clearAuthStorage();
          }
          const cause = refreshError.cause;
          return Promise.reject(cause instanceof Error ? cause : refreshError);
        }
        // SessionSuperseded / RefreshUncertain: keep credentials for the newer or
        // still-valid session; surface the original failure to the caller.
        const cause = refreshError.cause;
        return Promise.reject(cause instanceof Error ? cause : error);
      }
    }

    // Non-retryable 401: the (re)authenticated token was still rejected. Clear the
    // shared session, but never a session belonging to a newer generation than the
    // one this request carried, and never on a failed sign-in (there is no
    // session to end, and bumping the generation would remount the login page).
    if (error?.response?.status === 401 && !isLoginAttempt) {
      const originGeneration = originalRequest._authGeneration;
      const stored = getStoredAuth();
      if (
        stored.isAuthenticated &&
        (originGeneration == null || stored.generation === originGeneration)
      ) {
        revokeSessionOnServer();
        clearAuthStorage();
      }
    }

    return Promise.reject(error);
  };
};

// ── Shared request interceptor ────────────────────────────────────────────────
const createRequestInterceptor = () => {
  return (requestConfig) => {
    const headers = requestConfig.headers || {};
    const storedAuth = getStoredAuth();

    requestConfig.headers = headers;

    // Stamp the session identity this request belongs to, so the response handler
    // can tell "my token expired" from "another account signed in meanwhile" and never
    // replay an obsolete account's request as the current one.
    requestConfig._authGeneration = storedAuth.generation;
    requestConfig._authRevision = storedAuth.revision;

    // Always attach the token if we have one, even if the client-side
    // timer says it *might* be expired. The server validates the JWT
    // properly, and on 401 the response interceptor will attempt a token
    // refresh before logging the user out.
    if (storedAuth.token) {
      setHeader(headers, "Authorization", `Bearer ${storedAuth.token}`);
    }

    // Attach the logged-in username header so the backend can identify
    // the current user (e.g. for seller view detection).
    if (storedAuth.username) {
      setHeader(headers, "X-User-ID", storedAuth.username);
    }

    if (!hasHeader(headers, "Accept")) {
      setHeader(headers, "Accept", "application/json");
    }

    // Multipart uploads must keep the browser-generated boundary: axios builds
    // the whole Content-Type header itself when the body is a FormData, so the
    // JSON default must stay out of the way for those requests.
    if (typeof FormData !== "undefined" && requestConfig.data instanceof FormData) {
      removeHeader(headers, "Content-Type");
    } else if (!hasHeader(headers, "Content-Type")) {
      setHeader(headers, "Content-Type", "application/json");
    }

    return requestConfig;
  };
};

// ── Wire up api ──────────────────────────────────────────────────────────────
api.interceptors.request.use(createRequestInterceptor());

api.interceptors.response.use(
  (response) => response,
  createResponseErrorHandler(api)
);

// ── Wire up pubApi ───────────────────────────────────────────────────────────
pubApi.interceptors.request.use(createRequestInterceptor());

pubApi.interceptors.response.use(
  (response) => response,
  createResponseErrorHandler(pubApi)
);

// ── Wire up chatApi ─────────────────────────────────────────────────────────
// The admin console is JWT-guarded, so it needs the refresh-on-401 behaviour too.
chatApi.interceptors.request.use(createRequestInterceptor());

chatApi.interceptors.response.use(
  (response) => response,
  createResponseErrorHandler(chatApi)
);

// ── Wire up commentApi ──────────────────────────────────────────────────────
// Writes are JWT-guarded at the gateway, so the refresh-on-401 path applies here as
// well; anonymous reads simply go through with no Authorization header attached.
commentApi.interceptors.request.use(createRequestInterceptor());

commentApi.interceptors.response.use(
  (response) => response,
  createResponseErrorHandler(commentApi)
);

// ── Wire up newsApi ─────────────────────────────────────────────────────────
// Same split as commentApi: anonymous feed reads go through without a token,
// writes carry the JWT and the refresh-on-401 path applies to them.
newsApi.interceptors.request.use(createRequestInterceptor());

newsApi.interceptors.response.use(
  (response) => response,
  createResponseErrorHandler(newsApi)
);

export default api;
export { pubApi, chatApi, commentApi, newsApi, config };
