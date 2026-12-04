import React, { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import { describeAccountError, removeAccount } from "../api/userManageApi";

/**
 * Remove an account's sign-in identity, guarded by typing the name.
 *
 * This is the only irreversible action on the screen, and the two things that make it
 * dangerous are invisible from a table row: the person can never log in again, and the
 * username stays taken by the business row that sale history still points at. Requiring
 * the username to be retyped is not decoration - it is what makes an errant click on the
 * last menu item cost a keystroke instead of an account.
 *
 * Removal keeps that business row deliberately: request.created_by and
 * payment_plan_user.user_id reference it, so deleting it would rewrite history.
 */
const RemoveAccountDialog = ({ open, account, onClose, onRemoved }) => {
  const { t } = useTranslation();
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const username = account?.username || "";

  useEffect(() => {
    if (open) {
      setConfirmation("");
      setError("");
      setWorking(false);
    }
  }, [open, account]);

  const confirmed = confirmation.trim() === username && username !== "";

  const handleRemove = async () => {
    if (!confirmed) return;
    setError("");
    setWorking(true);
    try {
      const result = await removeAccount(username);
      if (onRemoved) onRemoved(result || { username });
      onClose?.();
    } catch (err) {
      console.error("Remove account failed", err);
      setError(describeAccountError(err, t));
      setWorking(false);
    }
  };

  return (
    <Dialog open={open} onClose={working ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{t("adminUsers.remove.title", { username })}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {error && (
            <Alert severity="error" onClose={() => setError("")}>
              {error}
            </Alert>
          )}

          <Alert severity="warning">
            {t("adminUsers.remove.warning", { username })}
          </Alert>

          <Typography variant="body2" color="text.secondary">
            {t("adminUsers.remove.keptNote")}
          </Typography>

          <TextField
            label={t("adminUsers.remove.confirmLabel")}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && confirmed) handleRemove();
            }}
            helperText={t("adminUsers.remove.confirmHint", { username })}
            fullWidth
            size="small"
            disabled={working}
            autoFocus
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputProps={{
              "aria-label": t("adminUsers.remove.confirmLabel"),
              enterKeyHint: "done",
            }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={working}>
          {t("common.cancel")}
        </Button>
        <Button
          onClick={handleRemove}
          variant="contained"
          color="error"
          disabled={working || !confirmed}
        >
          {working ? t("common.submitting") : t("adminUsers.remove.confirm")}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default RemoveAccountDialog;
