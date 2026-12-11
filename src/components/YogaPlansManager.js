import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Autocomplete,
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
import { addDays, displayDate } from "../util/yoga";

const SELLER = "/api/v1/yoga/seller";
const SEARCH_SIZE = 20;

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
 * create / top up / deactivate the buyer plans linked to it.
 *
 * Creating a plan no longer silently provisions a throwaway account. The buyer
 * box searches the account directory (four role/field groups, first non-empty
 * wins) and the seller picks the real person; only when nothing matches may
 * they explicitly confirm creating a new account, which then runs the old
 * provisioning + single-use setup-link flow.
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
  // Fresh setup link handed back by plan/create (NEW only). Email and in-app
  // delivery are best-effort, so the link is always shown copyable.
  const [linkDialog, setLinkDialog] = useState(null);
  // Save failures belong INSIDE the dialog. The page-level `error` banner is
  // rendered behind the open dialog, so a refusal written there is invisible
  // exactly where the seller is looking.
  const [dialogError, setDialogError] = useState("");

  // Buyer account picker state (create mode only).
  const [query, setQuery] = useState("");
  const [accounts, setAccounts] = useState([]);
  const [searchState, setSearchState] = useState("idle"); // idle | loading | done | error
  const [searchError, setSearchError] = useState("");
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState(null);
  const [newConsent, setNewConsent] = useState(false);
  const [composing, setComposing] = useState(false);

  const debounceRef = useRef(null);
  const seqRef = useRef(0);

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

  // Clear any pending debounce / in-flight search when the dialog closes or the
  // component unmounts, so a late response can never repopulate a closed picker.
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      seqRef.current += 1;
    };
  }, []);

  const resetPicker = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    seqRef.current += 1;
    setQuery("");
    setAccounts([]);
    setSearchState("idle");
    setSearchError("");
    setTotal(0);
    setPage(0);
    setSelected(null);
    setNewConsent(false);
    setComposing(false);
  }, []);

  const runSearch = useCallback(
    (q, targetPage, append) => {
      const seq = ++seqRef.current;
      setSearchState("loading");
      setSearchError("");
      pubApi
        .get(`${SELLER}/plan/accounts`, {
          params: { token, query: q, page: targetPage, size: SEARCH_SIZE },
        })
        .then((res) => {
          if (seq !== seqRef.current) return; // a newer search won
          const data = res.data || {};
          const rows = data.accounts || [];
          setAccounts((prev) => (append ? [...prev, ...rows] : rows));
          setTotal(data.total || 0);
          setPage(targetPage);
          setSearchState("done");
        })
        .catch((err) => {
          if (seq !== seqRef.current) return;
          console.error("Search accounts failed", err);
          setSearchState("error");
          setSearchError(err?.response?.data?.errorMessage || t("yogaPlans.search.failed"));
        });
    },
    [token, t]
  );

  const scheduleSearch = useCallback(
    (rawValue) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      const q = (rawValue || "").trim();
      if (!q) {
        seqRef.current += 1; // invalidate any in-flight request
        setAccounts([]);
        setSearchState("idle");
        setTotal(0);
        return;
      }
      debounceRef.current = setTimeout(() => runSearch(q, 0, false), 400);
    },
    [runSearch]
  );

  // Genuine typing invalidates the selection and re-debounces. MUI also fires
  // onInputChange on select, blur and clear; on blur it hands back the SELECTED
  // option's label, and treating that as typing would re-search for the literal
  // label ("Name — user") and wrongly report "no match" right after a valid
  // pick. So select/blur only reflect the chosen label into the box (inputValue
  // is controlled by query, so without this the field keeps showing what was
  // typed instead of the picked account), and neither re-searches or clears.
  const handleInputChange = (event, value, reason) => {
    if (reason === "selectOption" || reason === "blur") {
      setQuery(value);
      return;
    }
    if (reason === "reset") return;
    setQuery(value);
    setSelected(null);
    setNewConsent(false);
    setDialogError("");
    if (!composing) scheduleSearch(value);
  };

  const handleCompositionEnd = (event) => {
    setComposing(false);
    scheduleSearch(event.target.value);
  };

  const handleLoadMore = () => {
    const q = query.trim();
    if (!q) return;
    runSearch(q, page + 1, true);
  };

  const roleLabel = (roles) => {
    const list = roles || [];
    if (list.some((r) => String(r).toUpperCase() === "SELLER")) return t("adminHome.createUser.roleSeller");
    return t("adminHome.createUser.roleBuyer");
  };

  const openCreate = () => {
    resetPicker();
    setDialogError("");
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
    resetPicker();
    setDialogError("");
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

  const isCreate = Boolean(draft) && !draft.sellerPlanCode;
  const noMatches = searchState === "done" && accounts.length === 0 && query.trim().length > 0;
  // A buyer may hold several plans on this page. The server continues a new DAYS
  // package after the latest window that is still valid, so say up front what
  // the new plan will do instead of leaving the seller to guess.
  const buyerPlans = selected
    ? plans.filter((plan) => plan.buyerUsername === selected.username)
    : [];
  const runningDaysPlans = buyerPlans.filter(
    (plan) => plan.quotaType !== QUOTA_BOOKINGS && plan.validUntil && !plan.expired
  );
  const latestEnd = runningDaysPlans.reduce(
    (latest, plan) => (!latest || plan.validUntil > latest ? plan.validUntil : latest),
    null
  );
  const stackedStart = latestEnd ? addDays(latestEnd, 1) : null;
  const wantsDays = (draft?.quotaType || QUOTA_DAYS) !== QUOTA_BOOKINGS;
  const canSave = isCreate
    ? !saving && searchState !== "loading" && (Boolean(selected) || (noMatches && newConsent))
    : !saving;

  const handleCloseDialog = () => {
    if (saving) return;
    resetPicker();
    setDialogOpen(false);
  };

  const handleSave = async () => {
    setSaving(true);
    setError("");
    try {
      if (isCreate) {
        let account;
        if (selected) {
          account = { mode: "EXISTING", userId: selected.userId, username: selected.username };
        } else if (noMatches && newConsent) {
          account = { mode: "NEW", fullName: query.trim() };
        } else {
          setDialogError(t("yogaPlans.errors.selectTarget"));
          setSaving(false);
          return;
        }
        const payload = {
          token,
          account,
          buyerEmail: draft.buyerEmail.trim(),
          totalDays: Number(draft.totalDays),
          quotaType: draft.quotaType || QUOTA_DAYS,
          amountVnd: Number(draft.amountVnd || 0),
        };
        const res = await pubApi.post(`${SELLER}/plan/create`, payload);
        const link = res.data?.data?.setupLink;
        if (link) {
          // NEW account: keep the copyable one-time link dialog open.
          setLinkDialog({ link, buyer: account.fullName || "" });
          setNotice(t("yogaPlans.success.createdWithLink"));
        } else {
          // EXISTING account: no link to hand off, close and refresh the table.
          setNotice(t("yogaPlans.success.createdExisting"));
        }
        resetPicker();
        setDialogOpen(false);
      } else {
        await pubApi.post(`${SELLER}/plan/update`, {
          token,
          sellerPlanCode: draft.sellerPlanCode,
          buyerEmail: draft.buyerEmail.trim(),
          totalDays: Number(draft.totalDays),
          quotaType: draft.quotaType || QUOTA_DAYS,
          amountVnd: Number(draft.amountVnd || 0),
          state: draft.state,
        });
        setNotice(t("yogaPlans.success.updated"));
        setDialogOpen(false);
      }
      await loadPlans();
      setDialogError("");
    } catch (err) {
      console.error("Save plan failed", err);
      // The refusal body is empty for this endpoint, so the status is the only
      // signal: map it to an actionable localized sentence and keep the dialog
      // open so the seller can correct the input without retyping everything.
      const status = err?.response?.status;
      const serverMessage = err?.response?.data?.errorMessage;
      setDialogError(
        serverMessage
        || (status === 409
          ? t("yogaPlans.errors.conflict")
          : status === 502 || status === 503 || status === 504
            ? t("yogaPlans.errors.serviceUnreachable")
            : t("yogaPlans.errors.save"))
      );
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

  const searchHelper = (() => {
    if (searchState === "loading") return t("common.loading");
    if (searchState === "error") return searchError;
    if (noMatches) return t("yogaPlans.search.none");
    return "";
  })();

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

      <Dialog open={dialogOpen} onClose={saving ? undefined : handleCloseDialog} maxWidth="xs" fullWidth>
        <DialogTitle>
          {draft?.sellerPlanCode ? t("yogaPlans.editTitle") : t("yogaPlans.createTitle")}
        </DialogTitle>
        <DialogContent>
          {dialogError && (
            <Alert severity="error" onClose={() => setDialogError("")} sx={{ mb: 2 }}>
              {dialogError}
            </Alert>
          )}
          {isCreate && selected && wantsDays && stackedStart && (
            <Alert severity="info" sx={{ mb: 2 }}>
              {t("yogaPlans.stacking.continues", {
                end: displayDate(latestEnd),
                start: displayDate(stackedStart),
              })}
            </Alert>
          )}
          {isCreate && selected && wantsDays && !stackedStart && buyerPlans.length > 0 && (
            <Alert severity="info" sx={{ mb: 2 }}>
              {t("yogaPlans.stacking.expired")}
            </Alert>
          )}
          {isCreate && selected && !wantsDays && buyerPlans.length > 0 && (
            <Alert severity="info" sx={{ mb: 2 }}>
              {t("yogaPlans.stacking.bookingsAddUp")}
            </Alert>
          )}
          <Stack spacing={2} sx={{ pt: 1 }}>
            {isCreate ? (
              <>
                <Autocomplete
                  options={accounts}
                  getOptionKey={(o) => o.userId}
                  isOptionEqualToValue={(o, v) => o.userId === v.userId}
                  getOptionLabel={(o) => (typeof o === "string" ? o : `${o.fullName || o.username} — ${o.username}`)}
                  value={selected}
                  onChange={(e, val) => {
                    if (val) {
                      setSelected(val);
                      setNewConsent(false);
                      setDialogError("");
                    }
                  }}
                  inputValue={query}
                  onInputChange={handleInputChange}
                  freeSolo={false}
                  filterOptions={(x) => x}
                  getOptionDisabled={(o) => !o.active}
                  loading={searchState === "loading"}
                  disabled={saving}
                  fullWidth
                  componentsProps={{
                    paper: { sx: { maxWidth: "calc(100vw - 24px)" } },
                    listbox: {
                      sx: {
                        maxHeight: "min(320px, calc(var(--vvh, 100dvh) - 200px))",
                        overscrollBehavior: "contain",
                      },
                    },
                  }}
                  renderOption={(props, option) => (
                    <li {...props}>
                      <Stack sx={{ py: 0.25 }}>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {option.fullName || option.username}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {option.username} · {roleLabel(option.roles)}
                          {!option.active ? ` · ${t("yogaPlans.search.inactive")}` : ""}
                        </Typography>
                      </Stack>
                    </li>
                  )}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label={t("yogaPlans.buyer")}
                      error={searchState === "error"}
                      helperText={searchHelper}
                      inputProps={{
                        ...params.inputProps,
                        autoComplete: "off",
                        autoCorrect: "off",
                        spellCheck: false,
                        onCompositionStart: () => setComposing(true),
                        onCompositionEnd: handleCompositionEnd,
                      }}
                      slotProps={{ htmlInput: { ...params.inputProps, enterKeyHint: "search" } }}
                    />
                  )}
                />
                {accounts.length > 0 && searchState === "done" && accounts.length < total && (
                  <Button size="small" variant="text" onClick={handleLoadMore} disabled={saving}>
                    {t("yogaPlans.search.loadMore")}
                  </Button>
                )}
                {selected && (
                  // Two accounts can share a display name (a buyer called
                  // "micro02" next to the account "micro02"), and the plan only
                  // pays for the account whose USERNAME is bound here. Naming it
                  // outright stops a look-alike from being picked by accident.
                  <Typography variant="caption" color="text.secondary">
                    {t("yogaPlans.search.bindingTo", { username: selected.username })}
                  </Typography>
                )}
                {noMatches && (
                  <Alert severity="warning">
                    <Stack spacing={1}>
                      <Typography variant="body2">{t("yogaPlans.search.noAccount")}</Typography>
                      <Button
                        size="small"
                        variant={newConsent ? "contained" : "outlined"}
                        onClick={() => setNewConsent((v) => !v)}
                        disabled={saving}
                      >
                        {t("yogaPlans.search.createNew")}
                      </Button>
                      {newConsent && (
                        <Typography variant="caption" color="text.secondary">
                          {t("yogaPlans.search.createNewHint", { name: query.trim() })}
                        </Typography>
                      )}
                    </Stack>
                  </Alert>
                )}
              </>
            ) : (
              <TextField
                label={t("yogaPlans.buyer")}
                value={draft?.buyerName || ""}
                fullWidth
                disabled
              />
            )}
            <TextField
              label={t("yogaPlans.email")}
              value={draft?.buyerEmail || ""}
              onChange={(e) => setDraft((p) => ({ ...p, buyerEmail: e.target.value }))}
              fullWidth
              helperText={t("yogaPlans.emailHint")}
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
          <Button onClick={handleCloseDialog} disabled={saving}>{t("common.cancel")}</Button>
          <Button onClick={handleSave} variant="contained" disabled={!canSave}>
            {saving ? t("common.saving") : t("common.save")}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Fresh setup link for the seller to forward (NEW accounts only). The
          dialog intentionally stays open after copying: the link is a one-time
          secret. */}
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
