// src/context/AuthContext.js
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  AUTH_STATE_EVENT,
  clearAuthStorage,
  getStoredAuth,
  normalizeRole,
  storeAuth,
} from "./authStorage";

const AuthContext = createContext();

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
    return {
      auth: null,
      isAuthenticated: false,
      roles: [],
      userRole: "anonymoususer",
      username: "anonymousUser",
    };
  }, []);

  const getAuthStateFromStorage = useCallback(() => {
    const storedAuth = getStoredAuth();
    if (storedAuth.isExpired) {
      clearAuthStorage();
      return getUnauthenticatedState();
    }
    if (storedAuth.isAuthenticated) {
      return {
        auth: {
          token: storedAuth.token,
          refreshToken: storedAuth.refreshToken,
          roles: storedAuth.roles,
          userRole: storedAuth.userRole,
          username: storedAuth.username,
        },
        isAuthenticated: true,
        roles: storedAuth.roles,
        userRole: storedAuth.userRole || "anonymoususer",
        username: storedAuth.username || "anonymousUser",
      };
    }
    return getUnauthenticatedState();
  }, [getUnauthenticatedState]);

  const [authState, setAuthState] = useState(getAuthStateFromStorage);
  const { auth, isAuthenticated, roles, userRole, username } = authState;
  const [loading, setLoading] = useState(false);

  const syncAuthState = useCallback(() => {
    setAuthState(getAuthStateFromStorage());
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
      isAuthenticated: true,
      roles: normalized.roles,
      userRole: normalized.userRole || "anonymoususer",
      username: normalized.username || "anonymousUser",
    });

    return normalized;
  }, []);

  useEffect(() => {
    syncAuthState();

    // Same-tab notifications only. The session now lives in sessionStorage, so
    // there is deliberately NO cross-tab `storage` listener: a login in another
    // tab must never rewrite this tab's account (that is what made micro08's
    // tab chat as micro09 and write into micro09's thread).
    window.addEventListener(AUTH_STATE_EVENT, syncAuthState);

    return () => {
      window.removeEventListener(AUTH_STATE_EVENT, syncAuthState);
    };
  }, [syncAuthState]);

  const login = (data) => {
    return applyAuthState(data);
  };

  const logout = () => {
    clearAuthStorage();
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
