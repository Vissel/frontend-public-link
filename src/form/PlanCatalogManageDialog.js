import React, { useCallback, useEffect, useMemo, useState } from "react";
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
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import api, { CONTEXT_PATH } from "../api";
import { groupKey, normalizeGroup } from "../util/planGroup";

/**
 * Admin switches over the payment plan catalog itself (not a seller's copy of
 * it): every entry can be turned ACTIVE / INACTIVE and SHOWN / HIDDEN for every
 * account.
 *
 * The two switches mean different things and the dialog keeps them separate:
 * - state is functional. Only an ACTIVE plan can be used, so deactivating stops
 *   new assignments, purchases and conversions pointing at it.
 * - visibility is display only. A hidden entry leaves the plan listings, but
 *   nothing about it changes, so an order already opened against it still
 *   completes.
 *
 * Both are set-style mutations, so the dialog stays open after every change and
 * refreshes its own rows instead of closing on success.
 */
const PlanCatalogManageDialog = ({ open, onClose }) => {
    const { t } = useTranslation();
    const [plans, setPlans] = useState([]);
    const [loading, setLoading] = useState(false);
    const [busyCode, setBusyCode] = useState("");
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [groupFilter, setGroupFilter] = useState("ALL");

    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const res = await api.get(`${CONTEXT_PATH}/admin/v1/paymentPlan/all`);
            setPlans(res.data?.items || []);
            return true;
        } catch (err) {
            console.error("Failed to load payment plan catalog", err);
            setError(err?.response?.data?.errorMessage || t("planCatalog.errors.load"));
            return false;
        } finally {
            setLoading(false);
        }
    }, [t]);

    useEffect(() => {
        if (!open) {
            return;
        }
        setNotice("");
        setError("");
        load();
    }, [open, load]);

    const rows = useMemo(() => (groupFilter === "ALL"
        ? plans
        : plans.filter((plan) => normalizeGroup(plan.planGroup) === groupFilter)), [plans, groupFilter]);

    const setState = async (plan, next) => {
        setBusyCode(plan.planCode);
        setError("");
        setNotice("");
        try {
            await api.post(`${CONTEXT_PATH}/admin/v1/paymentPlan/state`, {
                planCode: plan.planCode,
                planState: next,
            });
            setNotice(t(next === "ACTIVE" ? "planCatalog.activated" : "planCatalog.deactivated", {
                plan: planLabel(plan, t),
            }));
            await load();
        } catch (err) {
            console.error("Failed to change plan state", err);
            setError(err?.response?.data?.errorMessage || t("planCatalog.errors.update"));
        } finally {
            setBusyCode("");
        }
    };

    const setHidden = async (plan, next) => {
        setBusyCode(plan.planCode);
        setError("");
        setNotice("");
        try {
            await api.post(`${CONTEXT_PATH}/admin/v1/paymentPlan/visibility`, {
                planCode: plan.planCode,
                hidden: next,
            });
            setNotice(t(next ? "planCatalog.hidden" : "planCatalog.shown", {
                plan: planLabel(plan, t),
            }));
            await load();
        } catch (err) {
            console.error("Failed to change plan visibility", err);
            setError(err?.response?.data?.errorMessage || t("planCatalog.errors.update"));
        } finally {
            setBusyCode("");
        }
    };

    return (
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
            <DialogTitle>{t("planCatalog.title")}</DialogTitle>
            <DialogContent dividers>
                <Stack spacing={2} sx={{ pt: 1 }}>
                    <Typography variant="body2" color="text.secondary">
                        {t("planCatalog.desc")}
                    </Typography>
                    {error && <Alert severity="error">{error}</Alert>}
                    {notice && <Alert severity="success">{notice}</Alert>}

                    <Box>
                        <ToggleButtonGroup
                            size="small"
                            exclusive
                            value={groupFilter}
                            onChange={(event, next) => next && setGroupFilter(next)}
                            sx={{ flexWrap: "wrap" }}
                        >
                            <ToggleButton value="ALL">{t("planCatalog.groupAll")}</ToggleButton>
                            <ToggleButton value="PRODUCT">{t("plans.group.PRODUCT.short")}</ToggleButton>
                            <ToggleButton value="BOOKING">{t("plans.group.BOOKING.short")}</ToggleButton>
                        </ToggleButtonGroup>
                    </Box>

                    {loading && plans.length === 0 ? (
                        <Typography variant="body2">{t("common.loading")}</Typography>
                    ) : (
                        <TableContainer sx={{ overflowX: "auto" }}>
                            <Table size="small" sx={{ minWidth: 560 }}>
                                <TableHead>
                                    <TableRow>
                                        <TableCell>{t("planCatalog.plan")}</TableCell>
                                        <TableCell>{t("planCatalog.group")}</TableCell>
                                        <TableCell>{t("planCatalog.state")}</TableCell>
                                        <TableCell>{t("planCatalog.visibility")}</TableCell>
                                        <TableCell align="right">{t("planCatalog.column")}</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {rows.length === 0 ? (
                                        <TableRow>
                                            <TableCell colSpan={5} align="center">
                                                {t("planCatalog.empty")}
                                            </TableCell>
                                        </TableRow>
                                    ) : rows.map((plan) => {
                                        const active = plan.planState === "ACTIVE";
                                        const busy = busyCode === plan.planCode;
                                        return (
                                            <TableRow
                                                key={plan.planCode}
                                                sx={{ opacity: active && !plan.hidden ? 1 : 0.75 }}
                                            >
                                                <TableCell>
                                                    {planLabel(plan, t)}
                                                    {plan.description ? (
                                                        <Typography
                                                            variant="caption"
                                                            display="block"
                                                            color="text.secondary"
                                                        >
                                                            {plan.description}
                                                        </Typography>
                                                    ) : null}
                                                </TableCell>
                                                <TableCell>
                                                    <Chip
                                                        size="small"
                                                        label={t(`${groupKey(plan.planGroup)}.short`)}
                                                        onClick={() => { }}
                                                        clickable={false}
                                                    />
                                                </TableCell>
                                                <TableCell>
                                                    <Chip
                                                        size="small"
                                                        color={active ? "success" : "default"}
                                                        label={t(active ? "common.active" : "common.inactive")}
                                                        onClick={() => { }}
                                                        clickable={false}
                                                    />
                                                </TableCell>
                                                <TableCell>
                                                    <Chip
                                                        size="small"
                                                        color={plan.hidden ? "default" : "info"}
                                                        label={t(plan.hidden
                                                            ? "planCatalog.hiddenLabel"
                                                            : "planCatalog.shownLabel")}
                                                        onClick={() => { }}
                                                        clickable={false}
                                                    />
                                                </TableCell>
                                                <TableCell align="right">
                                                    <Stack direction="row" spacing={1} useFlexGap
                                                        justifyContent="flex-end" flexWrap="wrap">
                                                        <Button
                                                            size="small"
                                                            variant="outlined"
                                                            color={active ? "warning" : "primary"}
                                                            disabled={busy}
                                                            onClick={() => setState(plan, active
                                                                ? "INACTIVE" : "ACTIVE")}
                                                        >
                                                            {t(active
                                                                ? "planCatalog.deactivate"
                                                                : "planCatalog.activate")}
                                                        </Button>
                                                        <Button
                                                            size="small"
                                                            variant="outlined"
                                                            disabled={busy}
                                                            onClick={() => setHidden(plan, !plan.hidden)}
                                                        >
                                                            {t(plan.hidden
                                                                ? "planCatalog.show"
                                                                : "planCatalog.hide")}
                                                        </Button>
                                                    </Stack>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    )}
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>{t("common.close")}</Button>
            </DialogActions>
        </Dialog>
    );
};

/** "30,000 VND · 7 days · 2 links", the same shape the pickers show. */
const planLabel = (plan, t) => [
    `${Number(plan.fee || 0).toLocaleString()} ₫`,
    t("planCatalog.days", { count: plan.planDay }),
    t("planCatalog.links", { count: plan.envCount }),
].join(" · ");

export default PlanCatalogManageDialog;
