import React, { useCallback, useState } from "react";
import {
    Alert,
    Box,
    Button,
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
import dayjs from "dayjs";
import { pubApi } from "../api";

const HISTORY_PATH = "/api/v1/bookings/history";
const PAGE_SIZE = 30;
const VISIBLE_ROWS = 6;
const ROW_HEIGHT = 48;

const statusColor = (record) => {
    if (record.status === "CANCELLED" || record.status === "REJECTED") return "default";
    if (record.paid) return "success";
    if (record.status === "WAITING_CONFIRM" || record.status === "PENDING_PAYMENT") return "warning";
    return "info";
};

const kindLabelKey = (kind) => {
    if (kind === "YOGA") return "booking.kinds.yoga";
    if (kind === "BADMINTON") return "booking.kinds.badminton";
    return "booking.kinds.order";
};

const formatBookedAt = (value) => {
    if (!value) return "\u2014";
    const d = dayjs(value);
    return d.isValid() ? d.format("DD/MM/YYYY HH:mm") : value;
};

/**
 * The signed-in account's own purchases across every product, shown on the
 * home page below the sale environments. Collapsed by default; expanding
 * triggers the history request. Sellers see the products they BOUGHT - their
 * own sales live in the workspace table above, never here.
 */
const BookingHistory = () => {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [data, setData] = useState(null);
    const [loadingMore, setLoadingMore] = useState(false);

    const load = useCallback(async (page = 1, append = false) => {
        setError("");
        if (append) {
            setLoadingMore(true);
        } else {
            setLoading(true);
        }
        try {
            const res = await pubApi.post(HISTORY_PATH, { page, size: PAGE_SIZE });
            const payload = res.data || null;
            setData((prev) => {
                if (!append || !prev) return payload;
                return {
                    ...payload,
                    records: [...(prev.records || []), ...(payload.records || [])],
                };
            });
        } catch (err) {
            console.error("Booking history load failed", err);
            setError(err?.response?.data?.errorMessage || t("booking.errors.load"));
        } finally {
            setLoading(false);
            setLoadingMore(false);
        }
    }, [t]);

    const toggleOpen = () => {
        setOpen((prev) => {
            const next = !prev;
            if (next && !data) {
                load(1, false);
            }
            return next;
        });
    };

    const records = data?.records || [];
    const maxHeight = `calc(${VISIBLE_ROWS} * ${ROW_HEIGHT}px + 52px)`;
    const nextPage = Math.floor(records.length / PAGE_SIZE) + 1;

    return (
        <Box>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: open ? 1.5 : 0 }} flexWrap="wrap" useFlexGap>
                <Button
                    size="small"
                    variant="outlined"
                    onClick={toggleOpen}
                    aria-expanded={open}
                    sx={{ minWidth: 0, px: 1.5 }}
                >
                    {open ? t("booking.collapse") : t("booking.expand")}
                </Button>
                <Typography variant="subtitle1" fontWeight={600}>
                    {t("booking.historyTitle")}
                </Typography>
                {open && data && (
                    <Typography variant="caption" color="text.secondary" sx={{ ml: { sm: "auto" } }}>
                        {t("booking.recordTotal", { count: data.total })}
                    </Typography>
                )}
            </Stack>

            {open && (
                <Stack spacing={1.5}>
                    {error && <Alert severity="error" onClose={() => setError("")}>{error}</Alert>}
                    {loading && (
                        <Stack direction="row" spacing={1} alignItems="center" sx={{ py: 2 }}>
                            <CircularProgress size={18} />
                            <Typography variant="body2" color="text.secondary">{t("common.loading")}</Typography>
                        </Stack>
                    )}
                    {!loading && records.length === 0 && (
                        <Typography variant="body2" color="text.secondary">{t("booking.historyEmpty")}</Typography>
                    )}
                    {!loading && records.length > 0 && (
                        <TableContainer sx={{ overflowX: "auto", maxHeight, overscrollBehavior: "contain" }}>
                            <Table size="small" stickyHeader sx={{ minWidth: 900 }}>
                                <TableHead>
                                    <TableRow>
                                        <TableCell>{t("booking.bookedAt")}</TableCell>
                                        <TableCell>{t("booking.type")}</TableCell>
                                        <TableCell>{t("booking.product")}</TableCell>
                                        <TableCell>{t("booking.item")}</TableCell>
                                        <TableCell>{t("booking.serviceDate")}</TableCell>
                                        <TableCell align="center">{t("booking.quantity")}</TableCell>
                                        <TableCell>{t("booking.status")}</TableCell>
                                        <TableCell>{t("booking.paid")}</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {records.map((record) => (
                                        <TableRow key={`${record.kind}-${record.recordId}`} hover>
                                            <TableCell sx={{ whiteSpace: "nowrap" }}>{formatBookedAt(record.bookedAt)}</TableCell>
                                            <TableCell sx={{ whiteSpace: "nowrap" }}>{t(kindLabelKey(record.kind))}</TableCell>
                                            <TableCell>{record.productName || "\u2014"}</TableCell>
                                            <TableCell>
                                                <Stack spacing={0.25}>
                                                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                                        {record.itemTitle || "\u2014"}
                                                    </Typography>
                                                    {record.coach && (
                                                        <Typography variant="caption" color="text.secondary">
                                                            {record.coach}
                                                        </Typography>
                                                    )}
                                                </Stack>
                                            </TableCell>
                                            <TableCell sx={{ whiteSpace: "nowrap" }}>
                                                {record.serviceDate
                                                    ? `${record.serviceDate} ${record.startTime || ""}${record.endTime ? `-${record.endTime}` : ""}`
                                                    : "\u2014"}
                                            </TableCell>
                                            <TableCell align="center">{record.quantity ?? "\u2014"}</TableCell>
                                            <TableCell>
                                                <Chip
                                                    size="small"
                                                    color={statusColor(record)}
                                                    label={record.status || "\u2014"}
                                                    onClick={() => { }}
                                                    clickable={false}
                                                />
                                            </TableCell>
                                            <TableCell>
                                                <Chip
                                                    size="small"
                                                    color={record.paid ? "success" : "default"}
                                                    label={record.paid ? t("common.yes") : t("common.no")}
                                                    onClick={() => { }}
                                                    clickable={false}
                                                />
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    )}
                    {data?.hasMore && (
                        <Button
                            size="small"
                            variant="outlined"
                            onClick={() => load(nextPage, true)}
                            disabled={loadingMore}
                            sx={{ alignSelf: "flex-start" }}
                        >
                            {loadingMore ? t("common.loading") : t("booking.loadMore")}
                        </Button>
                    )}
                </Stack>
            )}
        </Box>
    );
};

export default BookingHistory;
