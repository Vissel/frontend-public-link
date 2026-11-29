import React, { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { pubApi } from "../api";
import { useTranslation } from "react-i18next";
import { displayDate } from "../util/yoga";

const SELLER = "/api/v1/yoga/seller";

const formatVND = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? num.toLocaleString("en-US") : "-";
};

const QUOTA_DAYS = "DAYS";
const QUOTA_BOOKINGS = "BOOKINGS";

/** The consumed number in the unit this package itself counts. */
const usedOf = (plan) => (plan?.quotaType === QUOTA_BOOKINGS ? plan.usedBookings : plan?.usedDays);

/**
 * Seller yoga payment plans. Pick one of the seller's yoga environments, then
 * create / top up / deactivate the buyer plans linked to it. Creating a plan
 * provisions the buyer account and returns the single-use setup link, which
 * is shown copyable here and also emailed when the buyer has an address.
 */
const YogaPlansManager = () => {
  const { t } = useTranslation();
  const [envs, setEnvs] = useState([]);
  const [token, setToken] = useState("");
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copiedKey, setCopiedKey] = useState("");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  // Fresh setup link handed back by plan/create. Email and in-app delivery
  // are best-effort (buyer email, broker and SMTP must all be up), so the
  // link is always shown copyable as the reliable hand-off.
  const [linkDialog, setLinkDialog] = useState(null);

  useEffect(() => {
    pubApi
      .get(`${SELLER}/environments`)
      .then((res) => {
        const items = res.data || [];
        setEnvs(items);
        if (items.length > 0) setToken(items[0].publicLink);
      })
      .catch((err) => {
        console.error("Load yoga environments failed", err);
        setError(t("yogaPlans.errors.loadEnvs"));
      });
  }, [t]);

  const loadPlans = React.useCallback(async () => {
    if (!token) {
      setPlans([]);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await pubApi.get(`${SELLER}/plan/list`, { params: { token } });
      setPlans(res.data || []);
    } catch (err) {
      console.error("Load plans failed", err);
      setError(err?.response?.data?.errorMessage || t("yogaPlans.errors.load"));
    } finally {
      setLoading(false);
    }
  }, [token, t]);

  useEffect(() => {
    loadPlans();
  }, [loadPlans]);

  const openCreate = () => {
    setDraft({
      sellerPlanCode: "",
      buyerName: "",
      buyerEmail: "",
      totalDays: 1,
      amountVnd: "",
      quotaType: QUOTA_DAYS,
      consumed: false,
    });
    setDialogOpen(true);
  };

  const openEdit = (plan) => {
    setDraft({
      sellerPlanCode: plan.sellerPlanCode,
      buyerName: plan.buyerName,
      buyerEmail: plan.buyerEmail || "",
      totalDays: plan.totalDays,
      amountVnd: plan.amountVnd,
      state: plan.state,
      quotaType: plan.quotaType || QUOTA_DAYS,
      consumed: plan.quotaType === QUOTA_DAYS ? Boolean(plan.validFrom) : usedOf(plan) > 0,
    });
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!draft.buyerName.trim()) {
      setError(t("yogaPlans.errors.buyerRequired"));
      return;
    }
    setSaving(true);
    setError("");
    try {
      const isCreate = !draft.sellerPlanCode;
      const payload = {
        token,
        buyerName: draft.buyerName.trim(),
        buyerEmail: draft.buyerEmail.trim(),
        totalDays: Number(draft.totalDays),
        quotaType: draft.quotaType || QUOTA_DAYS,
        amountVnd: Number(draft.amountVnd || 0),
      };
      if (isCreate) {
        const res = await pubApi.post(`${SELLER}/plan/create`, payload);
        const link = res.data?.data?.setupLink;
        if (link) {
          setLinkDialog({ link, buyer: draft.buyerName.trim() });
        }
        setNotice(link ? t("yogaPlans.success.createdWithLink") : t("yogaPlans.success.created"));
      } else {
        await pubApi.post(`${SELLER}/plan/update`, {
          ...payload,
          sellerPlanCode: draft.sellerPlanCode,
          state: draft.state,
        });
        setNotice(t("yogaPlans.success.updated"));
      }
      setDialogOpen(false);
      await loadPlans();
    } catch (err) {
      console.error("Save plan failed", err);
      setError(err?.response?.data?.errorMessage || t("yogaPlans.errors.save"));
    } finally {
      setSaving(false);
    }
  };

  const copyText = (key, text) => {
    if (!text) return;
    const mark = () => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(""), 2000);
    };
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(mark).catch(() => { });
    }
  };

  if (envs.length === 0) {
    return (
      <Alert severity="info">{t("yogaPlans.noEnvironments")}</Alert>
    );
  }

  return (
    <Stack spacing={2}>
      {error && <Alert severity="error" onClose={() => setError("")}>{error}</Alert>}
      {notice && <Alert severity="success" onClose={() => setNotice("")}>{notice}</Alert>}

      <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ xs: "stretch", sm: "center" }}>
        <TextField
          select
          size="small"
          label={t("yogaPlans.environment")}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          sx={{ minWidth: 260 }}
        >
          {envs.map((env) => (
            <MenuItem key={env.envId} value={env.publicLink}>
              {env.productName || env.requestUUID?.slice(0, 8)}
            </MenuItem>
          ))}
        </TextField>
        <Button size="small" variant="contained" onClick={openCreate} disabled={!token}>
          {t("yogaPlans.newPlan")}
        </Button>
        <Typography variant="body2" color="text.secondary" sx={{ ml: "auto" }}>
          {t("setup.total")} {plans.length}
        </Typography>
      </Stack>

      <TableContainer sx={{ overflowX: "auto" }}>
        <Table size="small" sx={{ minWidth: 820 }}>
          <TableHead>
            <TableRow>
              <TableCell>{t("yogaPlans.buyer")}</TableCell>
              <TableCell>{t("yogaPlans.username")}</TableCell>
              <TableCell>{t("yogaPlans.email")}</TableCell>
              <TableCell align="center">{t("yogaPlans.quota")}</TableCell>
              <TableCell align="right">{t("yogaPlans.amount")}</TableCell>
              <TableCell>{t("yogaPlans.password")}</TableCell>
              <TableCell>{t("setup.column.state")}</TableCell>
              <TableCell align="right">{t("setup.column.action")}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {plans.length === 0 && (
              <TableRow>
                <TableCell colSpan={8}>
                  <Typography variant="body2" color="text.secondary">
                    {loading ? t("common.loading") : t("yogaPlans.empty")}
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            {plans.map((plan) => (
              <TableRow key={plan.sellerPlanCode} hover>
                <TableCell>{plan.buyerName}</TableCell>
                <TableCell>{plan.buyerUsername}</TableCell>
                <TableCell>{plan.buyerEmail || "—"}</TableCell>
                <TableCell align="center">
                  <Stack spacing={0.25}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {plan.quotaType === QUOTA_BOOKINGS
                        ? `${usedOf(plan)}/${plan.totalDays}`
                        : t("yogaPlans.daysRemaining", {
                          remaining: plan.remainingDays,
                          total: plan.totalDays,
                        })}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {plan.quotaType === QUOTA_BOOKINGS
                        ? t("yogaPlans.daysUsed", { count: plan.usedDays })
                        : t("yogaPlans.validUntil", { date: displayDate(plan.validUntil) })}
                    </Typography>
                    {plan.quotaType === QUOTA_DAYS && (
                      <Typography variant="caption" color="text.secondary">
                        {t("yogaPlans.bookingsUsed", { count: plan.usedBookings })}
                      </Typography>
                    )}
                  </Stack>
                </TableCell>
                <TableCell align="right">{formatVND(plan.amountVnd)} VND</TableCell>
                <TableCell>
                  <Chip
                    size="small"
                    color={plan.passwordSet ? "success" : "warning"}
                    label={plan.passwordSet ? t("yogaPlans.setPassword") : t("yogaPlans.notSetPassword")}
                  />
                </TableCell>
                <TableCell>
                  <Chip
                    size="small"
                    color={plan.expired ? "error" : plan.state === "ACTIVE" ? "success" : "default"}
                    label={plan.expired
                      ? t("countdown.expired")
                      : plan.state === "ACTIVE" ? t("common.active") : t("common.inactive")}
                    onClick={() => { }}
                    clickable={false}
                  />
                </TableCell>
                <TableCell align="right">
                  <Stack direction="row" spacing={0.5} justifyContent="flex-end">
                    <Button size="small" onClick={() => openEdit(plan)}>{t("yogaPlans.edit")}</Button>
                    {/* Resend is intentionally unavailable. The disabled Button
                        sits inside a span because disabled elements do not emit
                        the pointer events the Tooltip listens to. */}
                    <Tooltip title={t("yogaPlans.resendUnavailable")}>
                      <span>
                        <Button size="small" disabled>{t("yogaPlans.resend")}</Button>
                      </span>
                    </Tooltip>
                  </Stack>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={dialogOpen} onClose={saving ? undefined : () => setDialogOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>
          {draft?.sellerPlanCode ? t("yogaPlans.editTitle") : t("yogaPlans.createTitle")}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField
              label={t("yogaPlans.buyer")}
              value={draft?.buyerName || ""}
              onChange={(e) => setDraft((p) => ({ ...p, buyerName: e.target.value }))}
              disabled={Boolean(draft?.sellerPlanCode)}
              fullWidth
              required
            />
            <TextField
              label={t("yogaPlans.email")}
              value={draft?.buyerEmail || ""}
              onChange={(e) => setDraft((p) => ({ ...p, buyerEmail: e.target.value }))}
              fullWidth
            />
            <TextField
              select
              label={t("yogaPlans.quotaType")}
              value={draft?.quotaType || QUOTA_DAYS}
              onChange={(e) => setDraft((p) => ({ ...p, quotaType: e.target.value }))}
              fullWidth
              disabled={Boolean(draft?.consumed)}
              helperText={draft?.consumed ? t("yogaPlans.quotaTypeLocked") : t("yogaPlans.quotaTypeHint")}
            >
              <MenuItem value={QUOTA_DAYS}>{t("yogaPlans.quotaDays")}</MenuItem>
              <MenuItem value={QUOTA_BOOKINGS}>{t("yogaPlans.quotaBookings")}</MenuItem>
            </TextField>
            <TextField
              type="number"
              label={draft?.quotaType === QUOTA_BOOKINGS
                ? t("yogaPlans.quotaBookings")
                : t("yogaPlans.quotaDays")}
              value={draft?.totalDays ?? ""}
              onChange={(e) => setDraft((p) => ({ ...p, totalDays: e.target.value }))}
              inputProps={{ min: 1 }}
              fullWidth
            />
            <TextField
              type="number"
              label={t("yogaPlans.amount")}
              value={draft?.amountVnd ?? ""}
              onChange={(e) => setDraft((p) => ({ ...p, amountVnd: e.target.value }))}
              inputProps={{ min: 0 }}
              fullWidth
            />
            {draft?.sellerPlanCode && (
              <TextField
                select
                label={t("setup.column.state")}
                value={draft?.state || "ACTIVE"}
                onChange={(e) => setDraft((p) => ({ ...p, state: e.target.value }))}
                fullWidth
              >
                <MenuItem value="ACTIVE">{t("common.active")}</MenuItem>
                <MenuItem value="INACTIVE">{t("common.inactive")}</MenuItem>
              </TextField>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialogOpen(false)} disabled={saving}>{t("common.cancel")}</Button>
          <Button onClick={handleSave} variant="contained" disabled={saving}>
            {saving ? t("common.saving") : t("common.save")}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Fresh setup link for the seller to forward. The dialog intentionally
          stays open after copying: the link is a one-time secret. */}
      <Dialog open={Boolean(linkDialog)} onClose={() => setLinkDialog(null)} maxWidth="sm" fullWidth>
        <DialogTitle>{t("yogaPlans.linkTitle")}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ pt: 1 }}>
            <Typography variant="body2" color="text.secondary">
              {t("yogaPlans.linkHint", { buyer: linkDialog?.buyer || "" })}
            </Typography>
            <Stack direction="row" spacing={1}>
              <TextField
                size="small"
                fullWidth
                value={linkDialog?.link || ""}
                InputProps={{ readOnly: true }}
              />
              <Button
                variant="outlined"
                onClick={() => copyText("setup-link", linkDialog?.link)}
                sx={{ whiteSpace: "nowrap" }}
              >
                {copiedKey === "setup-link" ? t("common.copied") : t("common.copy")}
              </Button>
            </Stack>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button variant="contained" onClick={() => setLinkDialog(null)}>{t("common.close")}</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
};

export default YogaPlansManager;
