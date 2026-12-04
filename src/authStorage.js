/**
 * Shared, cross-tab authentication session.
 *
 * This session used to live in sessionStorage on purpose: an earlier release kept
 * two accounts apart by isolating each tab, because signing in as micro09 in a new
 * tab used to rewrite micro08's tab (via a localStorage `storage` event) and the
 * chat widget then resumed the wrong thread. Per-tab isolation solved that but
 * broke the obvious expectation that a fresh tab inherits your login.
 *
 * The product decision now is ONE shared session per browser profile/origin:
 * every tab is the same account, signing out signs every tab out, and switching
 * accounts switches every tab. That means the account-mixing hazard returns, so
 * it is handled where it actually belongs - by tearing down the outgoing
 * account's state on a generation change (see App.js / the chat lifecycle) and by
 * coordinating the one-use refresh token so two tabs cannot both rotate it (see
 * authCoordinator.js) - not by hiding the session from new tabs.
 *
 * The credential lives in a single versioned localStorage envelope. localStorage
 * is shared by every tab of one origin, so a write here notifies the others
 * through a native `storage` event (the writing tab does not receive its own, so
 * we also dispatch AUTH_STATE_EVENT for same-tab listeners).
 */

/** Not a refresh timer - the client refreshes on a 401. Kept as a worst-case hint
 * for how long a login without a refresh token may be trusted before re-auth. */
export const LOGIN_TIMEOUT_MS = 15 * 60 * 1000;

/** Same-tab notification that the stored session changed. Cross-tab changes arrive
 * through the native `storage` event, which the AuthContext also listens for. */
export const AUTH_STATE_EVENT = "auth-state-changed";

/** localStorage key of the single shared session envelope. */
export const AUTH_ENVELOPE_KEY = "publiclink:auth:v1";

/** The envelope schema this build reads/writes. A different number is rejected. */
const ENVELOPE_SCHEMA = 1;

/**
 * Legacy per-field keys used by releases before multi-role / before the shared
 * envelope. They are never read back; store/clear/remove purge them so no stale
 * browser-global (localStorage) or per-tab (sessionStorage) credential survives.
 */
export const AUTH_STORAGE_KEYS = {
  token: "token",
  loginTime: "loginTime",
  userRole: "userRole",
  roles: "roles",
  username: "username",
  refreshToken: "refreshToken",
};

export const normalizeRole = (role) =>
  String(role || "")
    .trim()
    .replace(/^ROLE_/i, "")
    .toLowerCase();

/**
 * The full role set of the session, normalised for comparison.
 *
 * An account can hold several roles at once (a seller who is also a writer), so a
 * single value cannot describe what it may do. `roles` is the capability set and
 * `userRole` stays the primary role for workspace routing, which is what every
 * pre-multi-role reader already expects.
 */
export const normalizeRoles = (roles, fallbackRole) => {
  const list = Array.isArray(roles) ? roles : roles ? [roles] : [];
  const normalised = list.map(normalizeRole).filter(Boolean);
  if (normalised.length > 0) {
    return [...new Set(normalised)];
  }
  const fallback = normalizeRole(fallbackRole);
  return fallback ? [fallback] : [];
};

// A page-lifetime mirror used only when localStorage is unavailable (private
// browsing that throws, quota exceeded, storage disabled). It cannot be shared
// across tabs, so a browser without localStorage keeps working within one tab but
// cannot inherit a login into a new one - that is a storage limitation, not a bug.
const memoryEnvelope = { current: null };

const localStore = () => {
  try {
    const probe = "__auth_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
};

/**
 * A stable identifier for THIS tab only. sessionStorage is per-tab, so two tabs get
 * two ids; a reload of the same tab keeps its id. The refresh coordinator uses it to
 * tell "I already own the refresh claim" from "another tab owns it".
 */
let cachedTabId = "";
export const getTabId = () => {
  if (cachedTabId) return cachedTabId;
  try {
    const existing = window.sessionStorage.getItem("publiclink:tabId");
    if (existing) {
      cachedTabId = existing;
      return cachedTabId;
    }
    const created =
      (window.crypto && window.crypto.randomUUID && window.crypto.randomUUID()) ||
      `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    window.sessionStorage.setItem("publiclink:tabId", created);
    cachedTabId = created;
    return cachedTabId;
  } catch {
    cachedTabId = `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return cachedTabId;
  }
};

const rawEnvelopeRead = () => {
  const store = localStore();
  if (store) {
    try {
      return store.getItem(AUTH_ENVELOPE_KEY);
    } catch {
      return null;
    }
  }
  return memoryEnvelope.current;
};

const rawEnvelopeWrite = (serialized) => {
  const store = localStore();
  if (store) {
    try {
      if (serialized) store.setItem(AUTH_ENVELOPE_KEY, serialized);
      else store.removeItem(AUTH_ENVELOPE_KEY);
    } catch {
      /* quota / disabled: the in-memory mirror below keeps this tab usable */
    }
  }
  memoryEnvelope.current = serialized;
};

/**
 * Decode the `exp` claim (seconds) from a JWT for a client-side expiry hint. This is
 * NOT validation - the server is authoritative - it only lets the tab avoid presenting
 * an obviously-dead access token as a live session before it attempts a refresh.
 */
const decodeAccessTokenExp = (token) => {
  if (!token || token.split(".").length < 2) return 0;
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const decoded = JSON.parse(
      typeof atob === "function" ? atob(payload) : Buffer.from(payload, "base64").toString("utf8")
    );
    return typeof decoded.exp === "number" ? decoded.exp * 1000 : 0;
  } catch {
    return 0;
  }
};

/** Validate a parsed envelope; anything malformed/unsupported becomes null. */
const parseEnvelope = (serialized) => {
  if (!serialized) return null;
  let env;
  try {
    env = JSON.parse(serialized);
  } catch {
    return null;
  }
  if (
    !env ||
    typeof env !== "object" ||
    env.schema !== ENVELOPE_SCHEMA ||
    !Number.isInteger(env.generation) ||
    !Number.isInteger(env.revision) ||
    (env.status !== "authenticated" && env.status !== "signedOut")
  ) {
    return null;
  }
  return env;
};

const blankEnvelope = () => ({
  schema: ENVELOPE_SCHEMA,
  generation: 0,
  revision: 0,
  status: "signedOut",
  loginTime: "",
  username: "",
  userRole: "",
  roles: [],
  token: "",
  refreshToken: "",
  expiresAt: 0,
});

/**
 * Read the current shared session, normalised for consumers.
 *
 * `isExpired` uses the access token's real `exp` hint (not the old fixed timer): the
 * session stays restorable while a refresh token exists, because a 401 triggers the
 * coordinated refresh before the user is ever asked to sign in again.
 */
export const getStoredAuth = () => {
  const env = parseEnvelope(rawEnvelopeRead()) || blankEnvelope();
  const token = env.token || "";
  const refreshToken = env.refreshToken || "";
  const accessExpiry = decodeAccessTokenExp(token);
  const accessTimedOut = Boolean(token) && accessExpiry > 0 && Date.now() >= accessExpiry;
  const isExpired = (accessTimedOut || !token) && !refreshToken;

  return {
    status: env.status,
    generation: env.generation,
    revision: env.revision,
    isAuthenticated: env.status === "authenticated" && Boolean(token || refreshToken),
    isExpired,
    loginTime: env.loginTime || "",
    refreshToken,
    roles: normalizeRoles(env.roles, env.userRole),
    token,
    userRole: env.userRole || "",
    username: env.username || "",
    expiresAt: env.expiresAt || 0,
  };
};

/**
 * Persist the session envelope and notify other listeners.
 *
 * `bump: "generation"` is a new identity (login / account switch): generation++ and
 * revision resets, which is what remounts the account-bound subtree so the previous
 * account's chat/drafts/caches are discarded. `bump: "revision"` is a token refresh:
 * generation is preserved so the account subtree is NOT remounted and drafts survive.
 */
export const storeAuth = (
  {
    token = "",
    refreshToken = "",
    userRole = "",
    roles = null,
    username = "",
    loginTime,
    expiresAt = 0,
  },
  { bump = "generation" } = {}
) => {
  const previous = parseEnvelope(rawEnvelopeRead()) || blankEnvelope();
  const isRefresh = bump === "revision" && previous.status === "authenticated";
  const roleSet = normalizeRoles(roles && roles.length ? roles : userRole);
  const resolvedUserRole = userRole || previous.userRole || roleSet[0] || "";

  const envelope = {
    schema: ENVELOPE_SCHEMA,
    generation: isRefresh ? previous.generation : previous.generation + 1,
    revision: isRefresh ? previous.revision + 1 : 0,
    status: "authenticated",
    loginTime: loginTime || (isRefresh ? previous.loginTime : String(Date.now())),
    username: username || previous.username || "",
    userRole: resolvedUserRole,
    roles: roleSet,
    token,
    refreshToken: refreshToken || (isRefresh ? previous.refreshToken : ""),
    expiresAt: expiresAt || decodeAccessTokenExp(token) || 0,
  };

  rawEnvelopeWrite(JSON.stringify(envelope));
  purgeLegacyKeys();
  window.dispatchEvent(new Event(AUTH_STATE_EVENT));
  return envelope;
};

/**
 * Clear the shared session. Writes a credential-free tombstone and bumps the
 * generation rather than deleting the key, so an in-flight refresh completion from
 * the outgoing session cannot resurrect itself (its generation no longer matches)
 * and every other tab observes the same signed-out state.
 */
export const clearAuthStorage = () => {
  const previous = parseEnvelope(rawEnvelopeRead()) || blankEnvelope();
  const tombstone = {
    schema: ENVELOPE_SCHEMA,
    generation: previous.generation + 1,
    revision: 0,
    status: "signedOut",
    loginTime: "",
    username: "",
    userRole: "",
    roles: [],
    token: "",
    refreshToken: "",
    expiresAt: 0,
  };
  rawEnvelopeWrite(JSON.stringify(tombstone));
  purgeLegacyKeys();
  window.dispatchEvent(new Event(AUTH_STATE_EVENT));
  return tombstone;
};

/** Drops the dead per-field keys left by earlier releases (both storages). */
const purgeLegacyKeys = () => {
  try {
    Object.values(AUTH_STORAGE_KEYS).forEach((key) => {
      window.localStorage.removeItem(key);
      window.sessionStorage.removeItem(key);
    });
  } catch {
    /* storage disabled: nothing to purge */
  }
};
