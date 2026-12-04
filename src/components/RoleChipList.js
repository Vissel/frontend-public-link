import React from "react";
import { Box, Chip, SvgIcon } from "@mui/material";
import { useTranslation } from "react-i18next";
import { roleChipColor, roleKeyOf, roleLabel } from "../util/roleLabels";

/**
 * The remove glyph. @mui/icons-material is not a dependency of this project, so the
 * cross is declared inline - and it carries the accessible name, because a delete icon
 * with no label is just a small target that destroys a permission.
 */
const RemoveRoleIcon = ({ label, ...rest }) => (
  <SvgIcon viewBox="0 0 24 24" fontSize="small" {...rest} aria-label={label} role="button" tabIndex={-1}>
    <path d="M12 2a10 10 0 100 20 10 10 0 000-20zm4.3 12.9l-1.4 1.4L12 13.4l-2.9 2.9-1.4-1.4L10.6 12 7.7 9.1l1.4-1.4L12 10.6l2.9-2.9 1.4 1.4L13.4 12l2.9 2.9z" />
  </SvgIcon>
);

/**
 * The chips that show what an account is allowed to be.
 *
 * Every role in the set gets its own chip. Folding them into one label would hide the
 * thing an admin is about to act on: an account that is SELLER and WRITER has to show
 * both, or revoking one looks like revoking the account.
 *
 * MUI 7 calls a Chip's onClick unconditionally, so each chip is given a no-op handler
 * and `clickable: false` - the theme's defaultProps already do this for a bare Chip, and
 * being explicit keeps the tap from throwing when this renders on a phone.
 */
const RoleChipList = ({ roles, onRevoke, busy = false, dense = false }) => {
  const { t } = useTranslation();
  const list = Array.isArray(roles) ? roles.filter(Boolean) : [];

  if (list.length === 0) {
    return <Box component="span">{"\u2014"}</Box>;
  }

  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5 }}>
      {list.map((role) => {
        const interactive = typeof onRevoke === "function" && !busy;
        return (
          <Chip
            key={roleKeyOf(role)}
            size={dense ? "small" : "medium"}
            variant={interactive ? "outlined" : "filled"}
            color={roleChipColor(role)}
            label={roleLabel(t, role)}
            onDelete={
              interactive
                ? () => onRevoke(role)
                : undefined
            }
            deleteIcon={
              interactive ? (
                <RemoveRoleIcon
                  label={t("adminUsers.role.removeAria", {
                    role: roleLabel(t, role),
                  })}
                />
              ) : undefined
            }
            clickable={false}
            // MUI 7 invokes onClick unconditionally, so it must always be callable:
            // a bare Chip on a phone throws on tap without it.
            onClick={interactive ? () => onRevoke(role) : () => { }}
            title={roleLabel(t, role)}
          />
        );
      })}
    </Box>
  );
};

export default RoleChipList;
