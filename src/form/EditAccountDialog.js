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
import { describeAccountError, updateAccount } from "../api/userManageApi";
import useDelayedClose from "../hooks/useDelayedClose";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Edit an account's display name and email.
 *
 * The username is read-only: it is the key the identity, the business row and every
 * sale record already refer to, so changing it is not an edit. Roles and activation are
 * deliberately absent here - each is its own guarded, separately confirmed action, and
 * folding them into one form is how a name correction silently deactivates somebody.
 *
 * Follows the repo's submit-then-close standard: success flashes and closes, a failure
 * stays open with the server's reason so the input is not lost.
 */
const EditAccountDialog = ({ open, account, onClose, onSaved }) => {
  const { t } = useTranslation();
  const { schedule, cancel } = useDelayedClose(onClose);

  // Manual dismissal has to clear the pending success timer, otherwise a dialog
  // closed early would still fire onClose and take the next thing the user opened.
  const dismiss = () => {
    cancel();
    onClose?.();
  };
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      cancel();
      setName(account?.name || "");
      setEmail(account?.email || "");
      setFieldErrors({});
      setError("");
      setSubmitting(false);
    }
  }, [open, account, cancel]);

  const validate = () => {
    const next = {};
    if (!name.trim()) {
      next.name = t("adminUsers.edit.errors.nameRequired");
    } else if (name.trim().length > 100) {
      next.name = t("adminUsers.edit.errors.nameTooLong");
    }
    const trimmedEmail = email.trim();
    if (trimmedEmail && (trimmedEmail.length > 100 || !EMAIL_PATTERN.test(trimmedEmail))) {
      next.email = t("adminUsers.edit.errors.emailInvalid");
    }
    setFieldErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async () => {
    setError("");
    if (!validate()) return;
    setSubmitting(true);
    try {
      const saved = await updateAccount(account.username, {
        name: name.trim(),
        email: email.trim(),
      });
      if (onSaved) onSaved(saved);
      schedule();
    } catch (err) {
      console.error("Edit account failed", err);
      setError(describeAccountError(err, t));
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onClose={submitting ? undefined : dismiss} maxWidth="sm" fullWidth>
      <DialogTitle>
        {t("adminUsers.edit.title", { username: account?.username || "" })}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && (
            <Alert severity="error" onClose={() => setError("")}>
              {error}
            </Alert>
          )}

          <TextField
            label={t("adminHome.username")}
            value={account?.username || ""}
            fullWidth
            size="small"
            InputProps={{ readOnly: true }}
            helperText={t("adminUsers.edit.usernameLocked")}
          />
          <TextField
            label={t("adminHome.name")}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setFieldErrors((prev) => ({ ...prev, name: "" }));
            }}
            error={Boolean(fieldErrors.name)}
            helperText={fieldErrors.name || ""}
            required
            fullWidth
            size="small"
            disabled={submitting}
            autoComplete="name"
            inputProps={{ enterKeyHint: "next" }}
          />
          <TextField
            label={t("adminHome.email")}
            type="email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setFieldErrors((prev) => ({ ...prev, email: "" }));
            }}
            error={Boolean(fieldErrors.email)}
            helperText={fieldErrors.email || t("adminUsers.edit.emailHint")}
            fullWidth
            size="small"
            disabled={submitting}
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputProps={{ enterKeyHint: "done" }}
          />

          <Typography variant="caption" color="text.secondary">
            {t("adminUsers.edit.note")}
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={dismiss} disabled={submitting}>
          {t("common.cancel")}
        </Button>
        <Button onClick={handleSubmit} variant="contained" disabled={submitting}>
          {submitting ? t("common.saving") : t("common.save")}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default EditAccountDialog;
