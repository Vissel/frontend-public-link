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
import api from "../api";
import { copyText } from "../util/clipboard";

const CONTEXT_PATH = "/publiclink";

/**
 * Admin-triggered password reset for any account.
 *
 * The generated password is never shown: the account service creates one that is
 * deliberately unreachable here, and the admin gets a single-use setup link to forward.
 * That is the whole point of the flow - an administrator can restore someone's access
 * without ever learning, or being able to reuse, their secret.
 *
 * The dialog stays open after success rather than auto-closing, because the link is the
 * thing the admin came for and it has to remain on screen to be copied.
 */
const ResetPasswordDialog = ({ open, account, onClose }) => {
  const { t } = useTranslation();
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [copied, setCopied] = useState(false);
  const username = account?.username || "";

  useEffect(() => {
    if (open) {
      setResult(null);
      setError("");
      setWorking(false);
      setCopied(false);
    }
  }, [open, account]);

  const handleReset = async () => {
    setError("");
    setWorking(true);
    try {
      const res = await api.post(`${CONTEXT_PATH}/admin/v1/user/resetPassword`, {
        username,
      });
      setResult(res.data);
    } catch (err) {
      console.error("Reset password failed", err);
      setError(
        err?.response?.data?.errorMessage ||
          err?.response?.data?.message ||
          t("adminHome.errors.resetPassword")
      );
    } finally {
      setWorking(false);
    }
  };

  const handleCopy = () => {
    copyText(result?.setupLink, () => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <Dialog open={open} onClose={working ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{t("adminHome.resetPasswordTitle", { username })}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && (
            <Alert severity="error" onClose={() => setError("")}>
              {error}
            </Alert>
          )}
          {result ? (
            <>
              <Alert severity="success">{t("adminHome.resetPasswordSuccess")}</Alert>
              <TextField
                label={t("adminHome.setupLink")}
                value={result.setupLink || ""}
                fullWidth
                multiline
                rows={2}
                InputProps={{ readOnly: true }}
              />
              <Button variant="outlined" onClick={handleCopy} sx={{ alignSelf: "flex-start" }}>
                {copied ? t("common.copied") : t("common.copy")}
              </Button>
            </>
          ) : (
            <Typography variant="body2" color="text.secondary">
              {t("adminHome.resetPasswordConfirm", { username })}
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={working}>
          {t("common.close")}
        </Button>
        {!result && (
          <Button onClick={handleReset} variant="contained" disabled={working}>
            {working ? t("common.loading") : t("adminHome.resetPassword")}
          </Button>
        )}
        {result && (
          <Button onClick={onClose} variant="contained">
            {t("common.done")}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default ResetPasswordDialog;
