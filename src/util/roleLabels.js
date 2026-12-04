/**
 * How a role is displayed, kept apart from what it authorises.
 *
 * The backend stores authorities (`Admin`, `Badminton_Admin`, `SELLER`, `BUYER`,
 * `WRITER`) and the session lowercases them for comparison. Neither spelling belongs on
 * screen: an administrator reading "SELLER" in a Vietnamese UI learns nothing, and
 * sending the display label back to the API would silently grant nothing. So the label
 * lives here, the authority stays on the wire, and `normalizeRole` maps one to the other.
 *
 * Keys resolve under `roles.*` in both translation files.
 */
import { normalizeRole } from "../authStorage";

const KNOWN = {
  admin: { labelKey: "roles.admin", chipColor: "error", hintKey: "roles.adminHint" },
  badminton_admin: {
    labelKey: "roles.badmintonAdmin",
    chipColor: "warning",
    hintKey: "roles.badmintonAdminHint",
  },
  seller: { labelKey: "roles.seller", chipColor: "primary", hintKey: "roles.sellerHint" },
  buyer: { labelKey: "roles.buyer", chipColor: "default", hintKey: "roles.buyerHint" },
  writer: { labelKey: "roles.writer", chipColor: "secondary", hintKey: "roles.writerHint" },
};

/** Normalised identity of an authority value, for comparisons. */
export const roleKeyOf = (role) => normalizeRole(role);

/** Translation key for the display name of a role. */
export const roleLabelKey = (role) => KNOWN[roleKeyOf(role)]?.labelKey || "roles.unknown";

/** Translation key for what a role is for, shown beside the picker. */
export const roleHintKey = (role) => KNOWN[roleKeyOf(role)]?.hintKey || "roles.unknownHint";

/**
 * Chip colour, chosen so the eye separates the three kinds at a glance: admins in red,
 * business accounts in blue/grey, and the news capability in purple. An unrecognised
 * value still renders - showing it in grey is better than hiding a grant the account has.
 */
export const roleChipColor = (role) => KNOWN[roleKeyOf(role)]?.chipColor || "default";

export const roleLabel = (t, role) => t(roleLabelKey(role), { defaultValue: role });

export const roleHint = (t, role) => t(roleHintKey(role), { defaultValue: "" });
