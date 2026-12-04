// src/ProtectedRoute.js
import React from "react";
import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "./AuthContext";

const normalizeRole = (role) =>
  String(role || "")
    .trim()
    .replace(/^ROLE_/i, "")
    .toLowerCase();

/**
 * Role gate for a route tree.
 *
 * Matches against the session's WHOLE role set, not just its primary role. An
 * account can be SELLER and WRITER at once, and which one arrives first is a routing
 * detail rather than a statement of capability - checking only the primary would
 * bounce a seller who was granted admin, and the bounce looks exactly like a
 * permissions bug from the inside.
 */
const ProtectedRoute = ({ allowedRoles, children }) => {
  const { auth, roles, userRole } = useAuth();

  if (!auth) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles && allowedRoles.length > 0) {
    const allowed = (roles || []).some((held) =>
      allowedRoles.some((role) => normalizeRole(role) === held)
    );
    if (!allowed) {
      // The session is valid, the account simply is not allowed here. Without
      // a reason this lands the user on a spotless login form, so they sign in
      // again and get bounced with nothing to read.
      return (
        <Navigate
          to="/login"
          replace
          state={{ deniedRole: normalizeRole(userRole) || "none" }}
        />
      );
    }
  }

  return children ? children : <Outlet />;
};

export default ProtectedRoute;
