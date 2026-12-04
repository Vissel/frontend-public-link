import axios from "axios";
import config from "./config";
import { clearAuthStorage, getStoredAuth, storeAuth } from "../authStorage";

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

// ── Refresh token state ──────────────────────────────────────────────────────
// Track refresh-in-progress and queue concurrent 401 requests so only one
// refresh call is made at a time.
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

/**
 * Call the backend refresh endpoint with the stored refresh token,
 * then persist the new token pair.
 *
 * RefreshTokenResponse uses 'accessToken' (not 'token'), so we map it
 * when writing back to localStorage.
 */
const refreshAuthToken = async () => {
  const storedAuth = getStoredAuth();
  if (!storedAuth.refreshToken) {
    throw new Error("No refresh token available");
  }

  const response = await axios.post(
    `${config.baseURL}/api/v1/auth/refresh`,
    { refreshToken: storedAuth.refreshToken },
    { withCredentials: true, timeout: config.timeout }
  );

  const data = response.data;
  const previous = getStoredAuth();
  // Every role, not just the first: a refresh is how a newly granted WRITER reaches
  // the browser without a logout, and keeping only roles[0] would leave the UI
  // showing the pre-change capability set until the session was rebuilt.
  const roles =
    Array.isArray(data.roles) && data.roles.length ? data.roles : previous.roles;

  storeAuth({
    token: data.accessToken,
    refreshToken: data.refreshToken,
    roles,
    userRole: roles?.[0] || previous.userRole || "",
    username: data.username || previous.username || "",
  });

  return data.accessToken;
};

// ── Shared 401 → refresh handler ─────────────────────────────────────────────
const createResponseErrorHandler = (instance) => {
  return async (error) => {
    const originalRequest = error.config;

    // Only attempt refresh when:
    // - 401 received
    // - not already retried
    // - not the refresh endpoint itself (avoid infinite loop)
    // - a refresh token exists in storage
    if (
      error?.response?.status === 401 &&
      !originalRequest._retry &&
      !originalRequest.url?.includes("/api/v1/auth/refresh") &&
      getStoredAuth().refreshToken
    ) {
      // Another refresh is in flight → queue this request
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then((newToken) => {
          originalRequest.headers["Authorization"] = `Bearer ${newToken}`;
          return instance(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const newToken = await refreshAuthToken();
        processQueue(null, newToken);
        originalRequest.headers["Authorization"] = `Bearer ${newToken}`;
        return instance(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        clearAuthStorage();
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    // Non-retryable 401 → just log out
    if (error?.response?.status === 401) {
      clearAuthStorage();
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
