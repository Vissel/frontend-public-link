import React, { useEffect, useMemo, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TextField,
    Typography,
} from "@mui/material";
import { DateTimePicker } from "@mui/x-date-pickers";
import dayjs from "dayjs";
import { useTranslation } from "react-i18next";
import { pubApi } from "../api";
import { copyText } from "../util/clipboard";
import { formatDateTime, fromInputValue, parsePlanDate, toInputValue } from "../util/planWindow";

/**
 * The server hands back a bare path such as /publink?token=... A link that is
 * meant to be handed to a buyer is useless without the origin, so both the text
 * shown and the text copied are absolute.
 */
const absoluteLink = (link) => {
    if (!link) return "";
    return /^https?:\/\//i.test(link) ? link : `${window.location.origin}${link}`;
};

/**
 * Admin control of one environment's live window.
 *
 * Three actions, all charged to a plan of the seller:
 * - activate: a closed link comes back for a chosen start plus a number of
 *   hours. Its old closing stamp is cleared and the public link is re-minted.
 * - deactivate: close now, or schedule the close by moving the planned end.
 * - extend: push the planned end later, inside the payment deadline of the plan
 *   the link is charged to. The plan itself is never moved here — a later
 *   deadline is a plan purchase (the "Extend plan" action).
 *
 * The deadline shown next to each plan is what the server refuses to cross, so
 * an admin can see before submitting why a window cannot reach further.
 */
const EnvironmentTimeDialog = ({ open, action, environment, onClose, onSaved }) => {
    const { t } = useTranslation();
    const [plans, setPlans] = useState([]);
    const [planCode, setPlanCode] = useState("");
    const [plansLoaded, setPlansLoaded] = useState(false);
    const [startValue, setStartValue] = useState("");
    const [endValue, setEndValue] = useState("");
    const [hours, setHours] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [savedLink, setSavedLink] = useState("");
    const [copied, setCopied] = useState(false);

    const needsPlan = action === "activate" || action === "extend";

    const loadPlans = async () => {
        setPlansLoaded(false);
        setError("");
        try {
            const res = await pubApi.get("/admin/v1/paymentPlan/userPlans", {
                params: { username: environment?.sellerName || "" },
            });
            const items = res.data?.items || [];
            // Only a plan that is running in its own right can pay for a link:
            // extension and conversion order rows carry no slot of their own.
            setPlans(items.filter(
                (i) => i.planState === "ACTIVE" && !i.extendDays && !i.convertsPlanUserCode
            ));
        } catch (err) {
            console.error("Failed to load seller plans", err);
            setError(err?.response?.data?.errorMessage || t("environmentDetail.time.errors.load"));
        } finally {
            setPlansLoaded(true);
        }
    };

    useEffect(() => {
        if (!open) {
            return;
        }
        setError("");
        setBusy(false);
        setCopied(false);
        setSavedLink("");
        setPlanCode("");
        setHours("");
        setStartValue(action === "activate" ? toInputValue(new Date()) : "");
        setEndValue(action === "deactivate" ? "" : (environment?.plannedEndedAt
            ? toInputValue(parsePlanDate(environment.plannedEndedAt))
            : ""));
        setPlans([]);
        if (needsPlan) {
            loadPlans();
        } else {
            setPlansLoaded(true);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, action, environment?.sellerName]);

    const selectedPlan = useMemo(
        () => plans.find((p) => p.planUserCode === planCode) || null,
        [plans, planCode]
    );
    const deadline = useMemo(
        () => (selectedPlan ? parsePlanDate(selectedPlan.endedDate) : null),
        [selectedPlan]
    );

    const computedEnd = useMemo(() => {
        const added = Number(hours);
        if (!added || added <= 0) {
            return null;
        }
        const base = action === "activate"
            ? (fromInputValue(startValue) || new Date())
            : (fromInputValue(endValue) || parsePlanDate(environment?.plannedEndedAt) || new Date());
        return new Date(base.getTime() + added * 3600000);
    }, [action, hours, startValue, endValue, environment?.plannedEndedAt]);

    const previewEnd = computedEnd || (endValue ? fromInputValue(endValue) : null);

    const submit = async (payload) => {
        setBusy(true);
        setError("");
        setSavedLink("");
        try {
            const res = await pubApi.post(`/admin/v1/environment/${action}`, payload);
            const link = res?.data?.publicLink || "";
            onSaved?.(res?.data || null);
            if (action !== "deactivate") {
                // The token inside the shared URL was minted for the old end, so
                // a reopened or stretched sale gets a new address to copy.
                setSavedLink(link);
                if (!link) onClose?.();
            } else {
                onClose?.();
            }
        } catch (err) {
            console.error(`Failed to ${action} environment`, err);
            setError(
                err?.response?.data?.errorMessage
                || t("environmentDetail.time.errors.submit", { action: t(`environmentDetail.time.${action}`) })
            );
        } finally {
            setBusy(false);
        }
    };

    const handleConfirm = () => {
        const requestUuid = environment?.requestUUID || environment?.requestUuid;
        if (!requestUuid) {
            setError(t("environmentDetail.errors.noUuid"));
            return;
        }
        if (action === "activate") {
            if (!planCode) {
                setError(t("environmentDetail.time.errors.plan"));
                return;
            }
            const start = fromInputValue(startValue);
            if (!start) {
                setError(t("environmentDetail.time.errors.start"));
                return;
            }
            const added = Number(hours);
            if (!added || added <= 0) {
                setError(t("environmentDetail.time.errors.hours"));
                return;
            }
            if (deadline && start.getTime() + added * 3600000 > deadline.getTime()) {
                setError(t("environmentDetail.time.errors.afterDeadline", {
                    deadline: formatDateTime(deadline),
                }));
                return;
            }
            submit({ requestUuid, planUserCode: planCode, startAt: start.getTime(), durationHours: added });
            return;
        }
        if (action === "deactivate") {
            const end = fromInputValue(endValue);
            submit({ requestUuid, endAt: end ? end.getTime() : null });
            return;
        }
        // extend
        const end = fromInputValue(endValue);
        const added = Number(hours);
        if (!end && (!added || added <= 0)) {
            setError(t("environmentDetail.time.errors.end"));
            return;
        }
        if (end && end.getTime() <= Date.now()) {
            setError(t("environmentDetail.time.errors.endInPast"));
            return;
        }
        if (planCode && deadline && end && end.getTime() > deadline.getTime()) {
            setError(t("environmentDetail.time.errors.afterDeadline", {
                deadline: formatDateTime(deadline),
            }));
            return;
        }
        const payload = { requestUuid };
        if (planCode) payload.planUserCode = planCode;
        if (end) payload.endAt = end.getTime();
        else payload.durationHours = added;
        submit(payload);
    };

    const title = t(`environmentDetail.time.${action}`);
    const showPlans = needsPlan && (plansLoaded || plans.length > 0);
    const shareLink = absoluteLink(savedLink);

    return (
        <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
            <DialogTitle>{title}</DialogTitle>
            <DialogContent dividers>
                <Stack spacing={2} sx={{ pt: 1 }}>
                    {error && <Alert severity="error">{error}</Alert>}
                    {savedLink && (
                        <Alert severity="success" variant="outlined">
                            <Stack spacing={1}>
                                <Typography variant="body2">
                                    {t("environmentDetail.time.savedWithNewLink")}
                                </Typography>
                                <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
                                    <Box sx={{ minWidth: 0, overflowWrap: "anywhere", fontSize: "0.8rem" }}>
                                        {shareLink}
                                    </Box>
                                    <Button
                                        size="small"
                                        variant="outlined"
                                        onClick={() => copyText(shareLink, () => {
                                            setCopied(true);
                                            setTimeout(() => setCopied(false), 2000);
                                        })}
                                    >
                                        {copied ? t("common.copied") : t("common.copy")}
                                    </Button>
                                </Stack>
                            </Stack>
                        </Alert>
                    )}

                    <Typography variant="body2" color="text.secondary">
                        {t(`environmentDetail.time.${action}Desc`)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                        {environment?.productName || "\u2014"}
                        {" · "}
                        {t("saleWindow.currentEnd")}:{" "}
                        {environment?.plannedEndedAt
                            ? formatDateTime(parsePlanDate(environment.plannedEndedAt))
                            : "\u2014"}
                    </Typography>

                    {action !== "deactivate" && (
                        <Alert severity="info" variant="outlined">
                            {t("environmentDetail.time.linkMustBePaid")}
                        </Alert>
                    )}

                    {showPlans && (
                        <TableContainer>
                            <Table size="small" sx={{ minWidth: 420 }}>
                                <TableHead>
                                    <TableRow>
                                        <TableCell>{t("environmentDetail.time.plan")}</TableCell>
                                        <TableCell>{t("environmentDetail.time.ends")}</TableCell>
                                        <TableCell>{t("environmentDetail.time.remaining")}</TableCell>
                                        <TableCell align="right">{t("environmentDetail.time.column")}</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {plans.length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={4} align="center">
                                                {t("environmentDetail.time.noUsablePlans")}
                                            </TableCell>
                                        </TableRow>
                                    ) : (
                                        plans.map((plan) => {
                                            const selected = plan.planUserCode === planCode;
                                            return (
                                                <TableRow
                                                    key={plan.planUserCode}
                                                    selected={selected}
                                                    sx={{ opacity: selected || plan.remaining > 0 ? 1 : 0.7 }}
                                                >
                                                    <TableCell>
                                                        {`${Number(plan.fee || 0).toLocaleString()} ₫ · ${plan.planDay} d · ${plan.envQuota} `}
                                                        <Chip
                                                            size="small"
                                                            label={plan.planGroup}
                                                            onClick={() => { }}
                                                            clickable={false}
                                                        />
                                                    </TableCell>
                                                    <TableCell>{plan.endedDate || "\u2014"}</TableCell>
                                                    <TableCell>{plan.remaining ?? 0}</TableCell>
                                                    <TableCell align="right">
                                                        <Button
                                                            size="small"
                                                            variant={selected ? "contained" : "outlined"}
                                                            disabled={busy}
                                                            onClick={() => setPlanCode(selected ? "" : plan.planUserCode)}
                                                        >
                                                            {selected
                                                                ? t("environmentDetail.time.selected")
                                                                : t("environmentDetail.time.use")}
                                                        </Button>
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })
                                    )}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    )}

                    {action === "activate" && (
                        <>
                            <DateTimePicker
                                label={t("environmentDetail.time.start")}
                                ampm={false}
                                value={startValue ? dayjs(startValue) : null}
                                disabled={busy}
                                onChange={(d) => setStartValue(d ? d.format("YYYY-MM-DDTHH:mm") : "")}
                                slotProps={{ textField: { fullWidth: true, size: "small" } }}
                            />
                            <DurationField
                                value={hours}
                                onChange={setHours}
                                disabled={busy}
                                label={t("environmentDetail.time.hours")}
                            />
                        </>
                    )}

                    {action === "extend" && (
                        <>
                            <DateTimePicker
                                label={t("environmentDetail.time.end")}
                                ampm={false}
                                value={endValue ? dayjs(endValue) : null}
                                disabled={busy}
                                onChange={(d) => {
                                    setEndValue(d ? d.format("YYYY-MM-DDTHH:mm") : "");
                                    if (d) setHours("");
                                }}
                                maxDateTime={deadline ? dayjs(toInputValue(deadline)) : undefined}
                                slotProps={{ textField: { fullWidth: true, size: "small" } }}
                            />
                            <DurationField
                                value={hours}
                                onChange={(next) => {
                                    setHours(next);
                                    if (Number(next) > 0) setEndValue("");
                                }}
                                disabled={busy}
                                label={t("environmentDetail.time.addHours")}
                            />
                        </>
                    )}

                    {action === "deactivate" && (
                        <DateTimePicker
                            label={t("environmentDetail.time.end")}
                            ampm={false}
                            value={endValue ? dayjs(endValue) : null}
                            disabled={busy}
                            onChange={(d) => setEndValue(d ? d.format("YYYY-MM-DDTHH:mm") : "")}
                            slotProps={{ textField: { fullWidth: true, size: "small" } }}
                        />
                    )}

                    {previewEnd && (
                        <Typography variant="caption" color="text.secondary">
                            {t("environmentDetail.time.previewEnd", {
                                end: formatDateTime(previewEnd),
                            })}
                            {deadline ? ` · ${t("environmentDetail.time.deadline", {
                                deadline: formatDateTime(deadline),
                            })}` : ""}
                        </Typography>
                    )}
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose} disabled={busy}>
                    {savedLink ? t("common.close") : t("common.cancel")}
                </Button>
                {action === "deactivate" && !savedLink && (
                    <Button
                        onClick={() => submit({
                            requestUuid: environment?.requestUUID || environment?.requestUuid,
                            endAt: null,
                        })}
                        color="error"
                        variant="outlined"
                        disabled={busy}
                    >
                        {t("saleWindow.closeNow")}
                    </Button>
                )}
                {!savedLink && (
                    <Button onClick={handleConfirm} variant="contained" disabled={busy}>
                        {busy ? t("common.saving") : t("common.confirm")}
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    );
};

const DurationField = ({ value, onChange, disabled, label }) => (
    <TextField
        label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        size="small"
        type="number"
        inputProps={{ min: 1, step: 1, inputMode: "numeric" }}
        inputMode="numeric"
        sx={{ maxWidth: 220 }}
    />
);

export default EnvironmentTimeDialog;
