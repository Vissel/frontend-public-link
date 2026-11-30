import React, { useEffect, useState } from "react";
import {
    Alert,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableRow,
    TextField,
    Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import { pubApi } from "../api";
import PaymentInfoPanel from "../components/PaymentInfoPanel";

const paymentTokenOf = (paymentUrl) => {
    if (!paymentUrl) return "";
    const match = /[?&]token=([^&]+)/.exec(paymentUrl);
    return match ? decodeURIComponent(match[1]) : "";
};

/**
 * Admin-side plan extension for the seller who owns an environment: sell extra
 * days on a running plan, hand over the payment link with its transfer panel,
 * and mark the order paid once the money lands - the same three steps the
 * setup page uses, scoped to one seller.
 */
const AdminExtendPlanDialog = ({ open, username, onClose, onSaved }) => {
    const { t } = useTranslation();
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [extendRow, setExtendRow] = useState(null);
    const [days, setDays] = useState(7);
    const [order, setOrder] = useState(null);
    const [paymentInfo, setPaymentInfo] = useState(null);
    const [busy, setBusy] = useState(false);
    const [copied, setCopied] = useState(false);

    const load = async () => {
        if (!username) return;
        setLoading(true);
        setError("");
        try {
            const res = await pubApi.get("/admin/v1/paymentPlan/userPlans", {
                params: { username },
            });
            setItems(res.data?.items || []);
        } catch (err) {
            console.error("Failed to load seller plans", err);
            setError(err?.response?.data?.errorMessage || t("environmentDetail.extendPlan.errors.load"));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (!open) return;
        setOrder(null);
        setExtendRow(null);
        setPaymentInfo(null);
        setNotice("");
        setError("");
        load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, username]);

    // The transfer panel reads the public payment page's own payload, so the
    // admin sees exactly what the payer will see.
    useEffect(() => {
        const token = paymentTokenOf(order?.paymentUrl);
        if (!token) {
            setPaymentInfo(null);
            return undefined;
        }
        let ignore = false;
        pubApi
            .post("/api/v1/publish/payment/info", { token })
            .then((res) => {
                if (!ignore) setPaymentInfo(res.data || null);
            })
            .catch((err) => {
                console.error("Failed to load payment info", err);
            });
        return () => {
            ignore = true;
        };
    }, [order]);

    const activePlans = items.filter(
        (i) => i.planState === "ACTIVE" && !i.extendDays && !i.convertsPlanUserCode
    );
    const pendingOrders = items.filter(
        (i) => i.paymentStatus === "CREATE" || i.paymentStatus === "WAITING_CONFIRM"
    );
    const paymentToken = paymentTokenOf(order?.paymentUrl);
    const orderCode = order?.extensionPlanUserCode || order?.planUserCode || "";

    const submitExtend = async () => {
        if (!extendRow) return;
        const wanted = Number(days);
        if (!wanted || wanted <= 0) {
            setError(t("environmentDetail.extendPlan.errors.days"));
            return;
        }
        setBusy(true);
        setError("");
        try {
            const res = await pubApi.post("/admin/v1/paymentPlan/extend", {
                planUserCode: extendRow.planUserCode,
                days: wanted,
            });
            setOrder(res.data || null);
            setExtendRow(null);
        } catch (err) {
            console.error("Failed to extend plan", err);
            setError(err?.response?.data?.errorMessage || t("environmentDetail.extendPlan.errors.extend"));
        } finally {
            setBusy(false);
        }
    };

    const markPaid = async (code) => {
        setBusy(true);
        setError("");
        try {
            await pubApi.post("/admin/v1/paymentPlan/payment/markPaid", {
                planUserCodes: [code],
                note: "",
                startAt: null,
            });
            setNotice(t("environmentDetail.extendPlan.paidDone"));
            setOrder(null);
            await load();
            onSaved?.();
        } catch (err) {
            console.error("Failed to mark paid", err);
            setError(err?.response?.data?.errorMessage || t("environmentDetail.extendPlan.errors.markPaid"));
        } finally {
            setBusy(false);
        }
    };

    const copyLink = async () => {
        if (!order?.paymentUrl) return;
        const text = /^https?:\/\//i.test(order.paymentUrl)
            ? order.paymentUrl
            : `${window.location.origin}${order.paymentUrl}`;
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch (err) {
            console.error("Copy failed", err);
        }
    };

    return (
        <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
            <DialogTitle>{t("environmentDetail.extendPlan.title")}</DialogTitle>
            <DialogContent dividers>
                <Stack spacing={2} sx={{ pt: 1 }}>
                    {error && <Alert severity="error">{error}</Alert>}
                    {notice && <Alert severity="success">{notice}</Alert>}
                    <Typography variant="body2" color="text.secondary">
                        {t("environmentDetail.extendPlan.desc", { username: username || "\u2014" })}
                    </Typography>

                    {order ? (
                        <Stack spacing={1.5}>
                            <Typography variant="subtitle2">
                                {t("environmentDetail.extendPlan.orderTitle", {
                                    days: order.days,
                                    fee: Number(order.fee || 0).toLocaleString(),
                                })}
                            </Typography>
                            {order.extendedEndDate && (
                                <Typography variant="body2">
                                    {t("environmentDetail.extendPlan.newEnd")}: {order.extendedEndDate}
                                </Typography>
                            )}
                            {order.paymentUrl && (
                                <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
                                    <Button
                                        size="small"
                                        variant="outlined"
                                        href={/^https?:\/\//i.test(order.paymentUrl)
                                            ? order.paymentUrl
                                            : `${window.location.origin}${order.paymentUrl}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                    >
                                        {t("environmentDetail.extendPlan.openPayment")}
                                    </Button>
                                    <Button size="small" variant="outlined" onClick={copyLink}>
                                        {copied
                                            ? t("common.copied")
                                            : t("environmentDetail.extendPlan.copyLink")}
                                    </Button>
                                </Stack>
                            )}
                            {paymentToken && (
                                <PaymentInfoPanel
                                    info={paymentInfo}
                                    token={paymentToken}
                                    status={order.paymentStatus || order.status || "CREATE"}
                                />
                            )}
                            <Button
                                variant="contained"
                                color="success"
                                disabled={busy}
                                onClick={() => markPaid(orderCode)}
                            >
                                {t("environmentDetail.extendPlan.markPaid")}
                            </Button>
                        </Stack>
                    ) : (
                        <>
                            <Table size="small">
                                <TableHead>
                                    <TableRow>
                                        <TableCell>{t("environmentDetail.extendPlan.plan")}</TableCell>
                                        <TableCell>{t("environmentDetail.extendPlan.endsAt")}</TableCell>
                                        <TableCell align="right">{t("environmentDetail.extendPlan.remaining")}</TableCell>
                                        <TableCell align="right">{t("environmentDetail.extendPlan.column")}</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {activePlans.length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={4} align="center">
                                                {loading
                                                    ? t("common.loading")
                                                    : t("environmentDetail.extendPlan.noActivePlans")}
                                            </TableCell>
                                        </TableRow>
                                    ) : (
                                        activePlans.map((plan) => (
                                            <TableRow key={plan.planUserCode}>
                                                <TableCell>{plan.displayName || plan.planUserCode}</TableCell>
                                                <TableCell>{plan.endedDate || "\u2014"}</TableCell>
                                                <TableCell align="right">{plan.remaining}</TableCell>
                                                <TableCell align="right">
                                                    <Button
                                                        size="small"
                                                        variant="outlined"
                                                        onClick={() => {
                                                            setExtendRow(plan);
                                                            setDays(plan.planDay || 7);
                                                        }}
                                                    >
                                                        {t("environmentDetail.extendPlan.extend")}
                                                    </Button>
                                                </TableCell>
                                            </TableRow>
                                        ))
                                    )}
                                </TableBody>
                            </Table>

                            {extendRow && (
                                <Stack direction="row" spacing={1} alignItems="center" useFlexGap>
                                    <TextField
                                        type="number"
                                        label={t("environmentDetail.extendPlan.days")}
                                        value={days}
                                        onChange={(e) => setDays(e.target.value)}
                                        inputProps={{ min: 1 }}
                                        sx={{ flex: "1 1 120px" }}
                                    />
                                    <Button
                                        variant="contained"
                                        disabled={busy}
                                        onClick={submitExtend}
                                        sx={{ flexShrink: 0 }}
                                    >
                                        {t("environmentDetail.extendPlan.confirm")}
                                    </Button>
                                    <Button
                                        disabled={busy}
                                        onClick={() => setExtendRow(null)}
                                        sx={{ flexShrink: 0 }}
                                    >
                                        {t("common.cancel")}
                                    </Button>
                                </Stack>
                            )}

                            {pendingOrders.length > 0 && (
                                <Stack spacing={1}>
                                    <Typography variant="subtitle2">
                                        {t("environmentDetail.extendPlan.pendingOrders")}
                                    </Typography>
                                    {pendingOrders.map((pending) => (
                                        <Stack
                                            key={pending.planUserCode}
                                            direction="row"
                                            spacing={1}
                                            alignItems="center"
                                            useFlexGap
                                            flexWrap="wrap"
                                        >
                                            <Typography variant="body2" sx={{ flex: "1 1 200px" }}>
                                                {pending.displayName || pending.planUserCode}
                                                {pending.extendDays
                                                    ? ` (+${pending.extendDays}d)`
                                                    : ""}
                                                {" · "}
                                                {Number(pending.fee || 0).toLocaleString()}
                                            </Typography>
                                            <Button
                                                size="small"
                                                variant="outlined"
                                                onClick={() => setOrder(pending)}
                                            >
                                                {t("environmentDetail.extendPlan.viewPayment")}
                                            </Button>
                                            <Button
                                                size="small"
                                                variant="contained"
                                                color="success"
                                                disabled={busy}
                                                onClick={() => markPaid(pending.planUserCode)}
                                            >
                                                {t("environmentDetail.extendPlan.markPaid")}
                                            </Button>
                                        </Stack>
                                    ))}
                                </Stack>
                            )}
                        </>
                    )}
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose} disabled={busy}>
                    {t("common.close")}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default AdminExtendPlanDialog;
