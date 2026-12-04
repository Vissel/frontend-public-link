import React, { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import { describeAccountError, setAccountActive } from "../api/userManageApi";
import { roleLabel } from "../util/roleLabels";

/**
 * Confirm activating or deactivating an account.
 *
 * Deactivation is the one action in this screen whose effect the admin cannot see from
 * the row: the account keeps its roles and its password and simply stops being able to
 * sign in, and an already-issued session lasts until its next refresh. Saying so here is
 * the difference between an admin meaning to do that and discovering it later.
 */
const ConfirmStatusDialog = ({ open, account, onClose, onChanged }) => {
  const { t } = useTranslation();
  const activate = account?.active === false;
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);

  useEffect(() => {
    if (open) {
      setError("");
      setWorking(false);
    }
  }, [open, account]);

  const handleConfirm = async () => {
    setError("");
    setWorking(true);
    try {
      const updated = await setAccountActive(account.username, activate);
      if (onChanged) onChanged(updated || { ...account, active: activate });
      onClose?.();
    } catch (err) {
      console.error("Account status change failed", err);
      setError(describeAccountError(err, t));
      setWorking(false);
    }
  };

  return (
    <Dialog open={open} onClose={working ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>
        {t(activate ? "adminUsers.status.activateTitle" : "adminUsers.status.deactivateTitle", {
          username: account?.username || "",
        })}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {error && (
            <Alert severity="error" onClose={() => setError("")}>
              {error}
            </Alert>
          )}
          <Typography variant="body2" color="text.secondary">
            {t(
              activate ? "adminUsers.status.activateConfirm" : "adminUsers.status.deactivateConfirm",
              { username: account?.username || "" }
            )}
          </Typography>
          {!activate && Array.isArray(account?.roles) && account.roles.length > 0 && (
            <Typography variant="body2" color="text.secondary">
              {t("adminUsers.status.rolesKept", {
                roles: account.roles.map((role) => roleLabel(t, role)).join(", "),
              })}
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={working}>
          {t("common.cancel")}
        </Button>
        <Button
          onClick={handleConfirm}
          variant="contained"
          color={activate ? "primary" : "error"}
          disabled={working}
        >
          {working
            ? t("common.submitting")
            : t(activate ? "adminUsers.status.activate" : "adminUsers.status.deactivate")}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ConfirmStatusDialog;
