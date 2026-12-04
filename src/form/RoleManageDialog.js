import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import {
  addAccountRole,
  describeAccountError,
  revokeAccountRole,
} from "../api/userManageApi";
import RoleChipList from "../components/RoleChipList";
import { roleKeyOf, roleLabel, roleHint } from "../util/roleLabels";

/**
 * Add and revoke the roles of one account.
 *
 * The whole granted set is on screen at once, each role with its own revoke, and the
 * picker only ever lists roles the account does not already hold. That shape is the
 * point: an account can be SELLER and WRITER together, so a single-choice dropdown
 * labelled "role" would make adding writer look like replacing seller - and the last
 * person who did that lost a workspace.
 *
 * Unlike the workspace's submit-once dialogs, this one stays open after an action.
 * Managing roles is a sequence of small, individually reversible edits, and closing on
 * each would mean reopening the row to undo what was just done. The table and this
 * dialog both reconcile from the complete role set the server returned, so nothing is
 * assumed about what else changed.
 */
const RoleManageDialog = ({
  open,
  account,
  grantableRoles = [],
  onClose,
  onChanged,
}) => {
  const { t } = useTranslation();
  const [roles, setRoles] = useState([]);
  const [pendingRole, setPendingRole] = useState("");
  const [working, setWorking] = useState(false);
  const [busyRole, setBusyRole] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (open) {
      setRoles(Array.isArray(account?.roles) ? account.roles : []);
      setPendingRole("");
      setWorking(false);
      setBusyRole(null);
      setError("");
      setNotice("");
    }
  }, [open, account]);

  const heldKeys = useMemo(() => new Set(roles.map(roleKeyOf)), [roles]);
  const options = useMemo(
    () => grantableRoles.filter((role) => !heldKeys.has(roleKeyOf(role))),
    [grantableRoles, heldKeys]
  );

  const apply = async (operation, role, verb) => {
    setError("");
    setNotice("");
    setWorking(true);
    setBusyRole(role);
    try {
      const updated = await operation(account.username, role);
      const next = Array.isArray(updated?.roles) ? updated.roles : roles;
      setRoles(next);
      setPendingRole("");
      setNotice(t(`adminUsers.role.${verb}Success`, {
        role: roleLabel(t, role),
        username: account.username,
      }));
      // The table needs the authoritative set, because a revoke can also move the
      // primary role and therefore change which filter row this account matches.
      if (onChanged) onChanged(updated);
    } catch (err) {
      console.error("Role change failed", err);
      // Left untouched on failure: an optimistic removal would have shown the account
      // without a role it still holds, and the admin would act on that.
      setError(describeAccountError(err, t));
    } finally {
      setWorking(false);
      setBusyRole(null);
    }
  };

  const handleAdd = () => {
    if (!pendingRole) return;
    apply(addAccountRole, pendingRole, "add");
  };

  const handleRevoke = (role) => apply(revokeAccountRole, role, "revoke");

  const busyFor = (role) => working && busyRole === role;

  return (
    <Dialog open={open} onClose={working ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>
        {t("adminUsers.role.title", { username: account?.username || "" })}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {error && (
            <Alert severity="error" onClose={() => setError("")}>
              {error}
            </Alert>
          )}
          {notice && (
            <Alert severity="success" onClose={() => setNotice("")}>
              {notice}
            </Alert>
          )}

          <Box>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              {t("adminUsers.role.current")}
            </Typography>
            <RoleChipList roles={roles} onRevoke={handleRevoke} busy={working} />
            {roles.length === 1 && (
              <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: "block" }}>
                {t("adminUsers.role.onlyOneHint")}
              </Typography>
            )}
          </Box>

          <Box>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              {t("adminUsers.role.addNew")}
            </Typography>
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={1}
              useFlexGap
              alignItems={{ sm: "flex-end" }}
            >
              <FormControl size="small" sx={{ minWidth: 0, flex: { sm: 1 } }}>
                <InputLabel id="grant-role-label">
                  {t("adminUsers.role.pickRole")}
                </InputLabel>
                <Select
                  labelId="grant-role-label"
                  label={t("adminUsers.role.pickRole")}
                  value={pendingRole}
                  onChange={(event) => setPendingRole(event.target.value)}
                  disabled={working || options.length === 0}
                  inputProps={{
                    "aria-label": t("adminUsers.role.pickRole"),
                    enterKeyHint: "done",
                  }}
                >
                  {options.map((role) => (
                    <MenuItem key={role} value={role}>
                      {roleLabel(t, role)}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <Button
                variant="contained"
                onClick={handleAdd}
                disabled={working || !pendingRole}
                sx={{ minWidth: { xs: "100%", sm: "auto" } }}
              >
                {busyFor(pendingRole) ? t("common.submitting") : t("adminUsers.role.add")}
              </Button>
            </Stack>
            {options.length === 0 && (
              <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: "block" }}>
                {t("adminUsers.role.allHeld")}
              </Typography>
            )}
            {pendingRole && (
              <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: "block" }}>
                {roleHint(t, pendingRole)}
              </Typography>
            )}
          </Box>

          <Typography variant="body2" color="text.secondary">
            {t("adminUsers.role.note")}
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={working}>
          {t("common.done")}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default RoleManageDialog;
