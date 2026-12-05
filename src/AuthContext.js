// src/context/AuthContext.js
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import axios from "axios";
import config from "./api/config";
import {
  AUTH_STATE_EVENT,
  clearAuthStorage,
  getStoredAuth,
  normalizeRole,
  storeAuth,
} from "./authStorage";

const AuthContext = createContext();

/**
 * Whether two auth snapshots are equivalent enough that re-rendering is pure churn.
 *
 * syncAuthState runs on focus / visibilitychange / pageshow / storage / the same-tab
 * event, all of which can fire while the session has not really changed. getAuthStateFromStorage
 * builds a fresh object every call, so without this comparison each of those events hands
 * consumers a brand-new `auth` reference - and any effect keyed on `auth` (the avatar fetch
 * in AccountMenu, for one) refires on every window focus. Returning the previous object when
 * the meaningful fields are unchanged stops that storm; only a real login/logout/switch or a
 * genuine token refresh (new token) produces a new reference.
 */
const sameAuthState = (a, b) => {
  if (!a || !b) return a === b;
  if (a.isAuthenticated !== b.isAuthenticated) return false;
  if (a.generation !== b.generation) return false;
  if (a.username !== b.username || a.userRole !== b.userRole) return false;
  if ((a.roles || []).join(",") !== (b.roles || []).join(",")) return false;
  const aa = a.auth;
  const ba = b.auth;
  if (Boolean(aa) !== Boolean(ba)) return false;
  if (aa && ba) {
    if (aa.token !== ba.token || aa.refreshToken !== ba.refreshToken) return false;
    if ((aa.roles || []).join(",") !== (ba.roles || []).join(",")) return false;
  }
  return true;
};

const normalizeAuthData = (data = {}, fallback = {}) => {
  const token = data.token || fallback.token || "";
  const username = data.username || "";
  const rawRoles = Array.isArray(data.roles)
    ? data.roles
    : data.role
      ? [data.role]
      : [];
  // Order matters and the backend guarantees it: the primary role arrives first, so
  // roles[0] is what workspace routing used to read out of the single field.
  const roles = [...new Set(rawRoles.map(normalizeRole).filter(Boolean))];
  const userRole = roles[0] || normalizeRole(data.role);

  return {
    authenticated:
      data.authenticated !== false && Boolean(token || username || userRole),
    refreshToken: data.refreshToken || "",
    roles,
    token,
    userRole,
    username,
  };
};
export const AuthProvider = ({ children }) => {
  const getUnauthenticatedState = useCallback(() => {
    // generation is read from storage even when signed out, so the tombstone's new
    // generation still flows to the account-bound subtree and tears down the outgoing
    // account instead of leaving its chat/drafts mounted on a null session.
    const { generation } = getStoredAuth();
    return {
      auth: null,
      generation,
      isAuthenticated: false,
      roles: [],
      userRole: "anonymoususer",
      username: "anonymousUser",
    };
  }, []);

  const getAuthStateFromStorage = useCallback(() => {
    const storedAuth = getStoredAuth();
    // Already signed out (a tombstone) or never logged in: return the empty state
    // WITHOUT clearing. Clearing dispatches AUTH_STATE_EVENT, which re-enters
    // syncAuthState -> this function; only an authenticated-but-expired session may
    // trigger a clear, or the two call each other until the stack overflows.
    if (!storedAuth.isAuthenticated) {
      return getUnauthenticatedState();
    }
    if (storedAuth.isExpired) {
      clearAuthStorage();
      return getUnauthenticatedState();
    }
    return {
      auth: {
        token: storedAuth.token,
        refreshToken: storedAuth.refreshToken,
        roles: storedAuth.roles,
        userRole: storedAuth.userRole,
        username: storedAuth.username,
      },
      generation: storedAuth.generation,
      isAuthenticated: true,
      roles: storedAuth.roles,
      userRole: storedAuth.userRole || "anonymoususer",
      username: storedAuth.username || "anonymousUser",
    };
  }, [getUnauthenticatedState]);

  const [authState, setAuthState] = useState(getAuthStateFromStorage);
  const { auth, generation, isAuthenticated, roles, userRole, username } = authState;
  const [loading, setLoading] = useState(false);

  const syncAuthState = useCallback(() => {
    const next = getAuthStateFromStorage();
    // Keep the previous reference when nothing meaningful changed, so focus/visibility/
    // storage events do not re-render the tree or refetch per-account data.
    setAuthState((prev) => (sameAuthState(prev, next) ? prev : next));
    setLoading(false);
  }, [getAuthStateFromStorage]);

  const applyAuthState = useCallback((data) => {
    const normalized = normalizeAuthData(data, {
      token: getStoredAuth().token,
    });

    if (!normalized.authenticated || !normalized.token) {
      clearAuthStorage();
      return null;
    }

    const loginTime = storeAuth({
      refreshToken: normalized.refreshToken,
      token: normalized.token,
      roles: normalized.roles,
      userRole: normalized.userRole,
      username: normalized.username,
    });

    setAuthState({
      auth: {
        token: normalized.token,
        timestamp: loginTime,
        refreshToken: normalized.refreshToken,
        roles: normalized.roles,
        userRole: normalized.userRole,
        username: normalized.username,
      },
      generation: getStoredAuth().generation,
      isAuthenticated: true,
      roles: normalized.roles,
      userRole: normalized.userRole || "anonymoususer",
      username: normalized.username || "anonymousUser",
    });

    return normalized;
  }, []);

  useEffect(() => {
    syncAuthState();

    // The session now lives in shared localStorage, so a login/logout/switch in any
    // tab is this tab's business too:
    //  - AUTH_STATE_EVENT fires in the writing tab (localStorage gives no self event).
    //  - The native `storage` event fires in every OTHER tab of the same origin.
    // Both just re-read the authoritative envelope rather than trusting event payloads,
    // which can be stale or absent. Re-reading on focus/pageshow/visibility recovers a
    // tab that was frozen on mobile and missed events while backgrounded. syncAuthState
    // reads storage and diffs state, so overlapping triggers are harmless and no event
    // is ever echoed back into storage.
    window.addEventListener(AUTH_STATE_EVENT, syncAuthState);
    window.addEventListener("storage", syncAuthState);
    window.addEventListener("focus", syncAuthState);
    window.addEventListener("pageshow", syncAuthState);
    document.addEventListener("visibilitychange", syncAuthState);

    return () => {
      window.removeEventListener(AUTH_STATE_EVENT, syncAuthState);
      window.removeEventListener("storage", syncAuthState);
      window.removeEventListener("focus", syncAuthState);
      window.removeEventListener("pageshow", syncAuthState);
      document.removeEventListener("visibilitychange", syncAuthState);
    };
  }, [syncAuthState]);

  const login = (data) => {
    return applyAuthState(data);
  };

  const logout = () => {
    // Revoke server-side before wiping local state, using a bare client so this call
    // never re-enters the refresh interceptor. Failure is swallowed: a dead token or a
    // network error must not leave the user stuck "logged in" locally - the client is
    // cleared regardless. Bumping the generation via clearAuthStorage also publishes a
    // tombstone so every other tab tears down the same account.
    const { refreshToken } = getStoredAuth();
    if (refreshToken) {
      axios
        .post(
          `${config.baseURL}/api/v1/auth/logout`,
          { refreshToken },
          { withCredentials: true, timeout: config.timeout }
        )
        .catch(() => {
          /* best-effort: local sign-out proceeds regardless */
        });
    }
    clearAuthStorage();
    // getUnauthenticatedState reads the current generation from the tombstone we just
    // wrote, so a peer refresh mid-logout is adopted rather than overwritten by a stale
    // generation number.
    setAuthState(getUnauthenticatedState());
  };

  /**
   * Whether the session holds a role.
   *
   * Written against the whole set rather than `userRole`, because an account can now
   * be a seller AND a writer: testing only the primary role makes a capability appear
   * missing whenever it was granted as the second one. Names are compared
   * normalised, so callers pass "writer" / "admin".
   */
  const hasRole = useCallback(
    (role) => normalizeRole(role) !== "" && roles.includes(normalizeRole(role)),
    [roles]
  );

  const hasAnyRole = useCallback(
    (candidates = []) => candidates.some((role) => hasRole(role)),
    [hasRole]
  );

  return (
    <AuthContext.Provider
      value={{
        auth,
        generation,
        hasAnyRole,
        hasRole,
        isAuthenticated,
        loading,
        login,
        logout,
        roles,
        userRole,
        username,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
