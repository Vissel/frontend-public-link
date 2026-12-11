import React, { useEffect, useState } from "react";
import {
    Alert,
    Chip,
    CircularProgress,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import { pubApi } from "../api";
import { displayDate } from "../util/yoga";

const formatVND = (value) => {
    const num = Number(value);
    if (!Number.isFinite(num)) return "-";
    return num.toLocaleString("en-US");
};

/** The quota number in the unit the package itself counts. */
const usedOf = (plan) => (plan.quotaType === "BOOKINGS" ? plan.usedBookings : plan.usedDays);

/**
 * The plans the signed-in account holds: a seller sees the platform plans
 * assigned to them, a buyer sees the packages sellers issued to them. Moved
 * here from the account page ("Paid plans" on the Manage page); the
 * identity always comes from the gateway header, never from a parameter.
 */
const PlanPackagesTable = ({ asSeller = false }) => {
    const { t } = useTranslation();
    const [rows, setRows] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError("");
        const url = asSeller ? "/api/v1/sellerPlan/myPlans" : "/api/v1/account/myPackages";
        pubApi
            .get(url)
            .then((res) => {
                if (cancelled) return;
                setRows(asSeller ? (res.data?.items || []) : (res.data || []));
            })
            .catch((err) => {
                if (cancelled) return;
                console.error("Failed to load own plans", err);
                setError(err?.response?.data?.errorMessage || t("selfAccount.errors.load"));
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [asSeller, t]);

    if (loading) {
        return (
            <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="center" sx={{ py: 4 }}>
                <CircularProgress size={20} />
                <Typography variant="body2" color="text.secondary">
                    {t("common.loading")}
                </Typography>
            </Stack>
        );
    }

    return (
        <Stack spacing={1.5}>
            {error && <Alert severity="error" onClose={() => setError("")}>{error}</Alert>}
            <TableContainer sx={{ overflowX: "auto" }}>
                <Table size="small" sx={{ minWidth: 700 }}>
                    <TableHead>
                        <TableRow>
                            {asSeller ? (
                                <>
                                    <TableCell align="right">{t("setup.column.fee")}</TableCell>
                                    <TableCell align="center">{t("setup.column.days")}</TableCell>
                                    <TableCell align="center">{t("setup.column.quota")}</TableCell>
                                    <TableCell>{t("setup.column.state")}</TableCell>
                                    <TableCell>{t("setup.column.activeDate")}</TableCell>
                                    <TableCell>{t("setup.column.endedDate")}</TableCell>
                                </>
                            ) : (
                                <>
                                    <TableCell>{t("selfAccount.package")}</TableCell>
                                    <TableCell>{t("selfAccount.seller")}</TableCell>
                                    <TableCell align="center">{t("yogaPlans.quota")}</TableCell>
                                    <TableCell align="right">{t("yogaPlans.amount")}</TableCell>
                                    <TableCell>{t("setup.column.state")}</TableCell>
                                </>
                            )}
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {rows.length === 0 && (
                            <TableRow>
                                <TableCell colSpan={asSeller ? 6 : 5}>
                                    <Typography variant="body2" color="text.secondary">
                                        {asSeller ? t("selfAccount.empty") : t("selfAccount.packagesEmpty")}
                                    </Typography>
                                </TableCell>
                            </TableRow>
                        )}
                        {asSeller
                            ? rows.map((plan) => (
                                <TableRow key={plan.planUserCode} hover>
                                    <TableCell align="right">{formatVND(plan.fee)}</TableCell>
                                    <TableCell align="center">{plan.planDay}</TableCell>
                                    <TableCell align="center">{plan.usedCount}/{plan.envQuota}</TableCell>
                                    <TableCell>
                                        <Chip
                                            size="small"
                                            color={plan.remaining > 0 ? "success" : "default"}
                                            label={`${t("selfAccount.remaining")} ${plan.remaining}`}
                                            onClick={() => { }}
                                            clickable={false}
                                        />
                                    </TableCell>
                                    <TableCell>{plan.activeDate || "\u2014"}</TableCell>
                                    <TableCell>{plan.endedDate || "\u2014"}</TableCell>
                                </TableRow>
                            ))
                            : rows.map((plan) => (
                                <TableRow key={plan.sellerPlanCode} hover>
                                    <TableCell>{plan.productName || plan.envId}</TableCell>
                                    <TableCell>{plan.sellerUsername}</TableCell>
                                    <TableCell align="center">
                                        <Stack spacing={0.25}>
                                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                                {plan.quotaType === "BOOKINGS"
                                                    ? `${usedOf(plan)}/${plan.totalDays}`
                                                    : t("yogaPlans.daysRemaining", {
                                                        remaining: plan.remainingDays,
                                                        total: plan.totalDays,
                                                    })}
                                            </Typography>
                                            <Typography variant="caption" color="text.secondary">
                                                {plan.quotaType === "BOOKINGS"
                                                    ? t("yogaPlans.daysUsed", { count: plan.usedDays })
                                                    : t("yogaPlans.validUntil", { date: displayDate(plan.validUntil) })}
                                            </Typography>
                                            {plan.quotaType !== "BOOKINGS" && (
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
                                            color={plan.expired ? "error" : plan.state === "ACTIVE" ? "success" : "default"}
                                            label={plan.expired
                                                ? t("countdown.expired")
                                                : plan.state === "ACTIVE" ? t("common.active") : t("common.inactive")}
                                            onClick={() => { }}
                                            clickable={false}
                                        />
                                    </TableCell>
                                </TableRow>
                            ))}
                    </TableBody>
                </Table>
            </TableContainer>
        </Stack>
    );
};

export default PlanPackagesTable;
