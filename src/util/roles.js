/**
 * Role names and the one rule for where a session lands.
 *
 * The backend stores authorities as `Admin`, `Badminton_Admin`, `SELLER`, `BUYER` and
 * `WRITER`; the session keeps them lowercased so every comparison in the app is
 * case-insensitive by construction. Keep these constants in step with
 * `adapter/security/Role` - the gateway's own matchers are case-sensitive, so a typo
 * here changes who the UI thinks is an administrator.
 *
 * An account holds a SET of these. Two different questions get asked of it, and
 * conflating them is what makes a seller-who-is-also-writer look broken:
 *
 *   - "may this account do X" is answered by the whole set (hasAnyRole), and
 *   - "which workspace should it open" is answered by the precedence below, because
 *     one screen has to be the landing page.
 */
export const ROLE = {
  ADMIN: "admin",
  BADMINTON_ADMIN: "badminton_admin",
  SELLER: "seller",
  BUYER: "buyer",
  WRITER: "writer",
};

/**
 * Everything the plan-purchase side refuses to sell to, and everything that gets the
 * admin workspace. Both admin roles are listed because the gateway treats
 * Badminton_Admin as an admin on /publiclink/admin/v1/** and on the news routes.
 */
export const ADMIN_ROLES = [ROLE.ADMIN, ROLE.BADMINTON_ADMIN];

/** May author a news post: a writer, or an admin acting as one. */
export const NEWS_AUTHOR_ROLES = [...ADMIN_ROLES, ROLE.WRITER];

/** Precedence for choosing a landing workspace out of a role set. */
const LANDING_ORDER = [
  { role: ROLE.ADMIN, to: "/adminHome" },
  { role: ROLE.BADMINTON_ADMIN, to: "/adminHome" },
  { role: ROLE.SELLER, to: "/home" },
  // A buyer shares the same home page as a seller; the page itself hides the
  // seller tools, so a buyer lands on their profile plus booking history.
  { role: ROLE.BUYER, to: "/home" },
  // Writer is a capability, not a business account: it owns no plan and has no
  // workspace, so the community feed is the only screen that means something.
  { role: ROLE.WRITER, to: "/news" },
];

/**
 * Where a signed-in session belongs.
 *
 * `roles` is the whole set; the first entry that carries a landing destination wins,
 * so [SELLER, WRITER] goes to the seller workspace and [WRITER] alone goes to the
 * news feed. Falls back to the primary role for a session that reported no set, and
 * to the plan screen for any other signed-in role, which every such account may open.
 */
export const landingRouteFor = ({ roles, userRole, isAuthenticated }) => {
  const held = Array.isArray(roles) ? roles : [];
  for (const entry of LANDING_ORDER) {
    if (held.includes(entry.role)) {
      return entry.to;
    }
  }
  if (userRole) {
    const match = LANDING_ORDER.find((entry) => entry.role === userRole);
    if (match) {
      return match.to;
    }
  }
  return isAuthenticated ? "/morePlan" : "/login";
};
