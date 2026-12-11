import React, { useCallback, useEffect, useState } from "react";
import {
    Alert,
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
import { useNavigate } from "react-router-dom";
import dayjs from "dayjs";
import { pubApi } from "../api";
import CardWrapper from "./CardWrapper";
import SectionToggleHeader from "./SectionToggleHeader";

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
 * In-app address of the environment a history row belongs to. The server
 * sends the stored public link, which is the bare minted token; older/other
 * payloads may already carry the full /publink?token= path, so both shapes
 * resolve to the same route.
 */
const publinkHref = (publicLink) => {
    if (!publicLink) return null;
    if (publicLink.startsWith("/")) return publicLink;
    return `/publink?token=${encodeURIComponent(publicLink)}`;
};

/**
 * The signed-in account's own purchases across every product, shown on the
 * home page below the sale environments. Collapsed by default; expanding
 * triggers the history request. Sellers see the products they BOUGHT - their
 * own sales live in the workspace table above, never here.
 *
 * `initialOpen` starts the section expanded and fetches at once, which is how
 * the Manage page's "expand history" deep link lands on a filled table.
 * `manageHref` renders a "Manage" button beside the toggle (Home only) that
 * jumps into the Manage page with this section preselected.
 */
const BookingHistory = ({ initialOpen = false, manageHref = null }) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [open, setOpen] = useState(Boolean(initialOpen));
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

    // Deep link: the section is already open, so load without waiting for a tap.
    useEffect(() => {
        if (initialOpen) {
            load(1, false);
        }
    }, [initialOpen, load]);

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
        // The history is a table like every other section on the page, so it
        // lives on the same bordered white card instead of floating on the page
        // background. The card is rendered in the collapsed state too: the
        // toggle bar is the section's header, not a separate strip.
        <CardWrapper data-testid="booking-history-card" sx={{ p: { xs: 1.5, sm: 2 } }}>
            {/* The section title is the control: the filled bar is the whole
                tappable row, the chevron flips when the table opens, and the
                record total rides on the right as meta. The optional Manage
                button jumps to the same section on the Manage page. */}
            <Stack
                direction="row"
                alignItems="center"
                spacing={1}
                sx={{ mb: open ? 1.5 : 0 }}
            >
                <SectionToggleHeader
                    title={t("booking.historyTitle")}
                    open={open}
                    onToggle={toggleOpen}
                    meta={open && data ? t("booking.recordTotal", { count: data.total }) : null}
                    sx={{
                        flex: 1,
                        width: "auto",
                        bgcolor: "blueGrey.50",
                        borderRadius: 3,
                        px: 2,
                        py: 1,
                        "&:hover": { bgcolor: "blueGrey.100" },
                    }}
                />
                {manageHref ? (
                    <Button
                        size="small"
                        variant="outlined"
                        onClick={() => navigate(manageHref)}
                        sx={{ flexShrink: 0, whiteSpace: "nowrap" }}
                    >
                        {t("common.manage")}
                    </Button>
                ) : null}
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
                                    {records.map((record) => {
                                        // The whole row is the link into the environment's
                                        // public page. Only rows that actually carry a link
                                        // are clickable; the cursor reflects that so a
                                        // link-less row never promises a destination.
                                        const href = publinkHref(record.publicLink);
                                        return (
                                            <TableRow
                                                key={`${record.kind}-${record.recordId}`}
                                                hover
                                                onClick={href ? () => navigate(href) : undefined}
                                                sx={{ cursor: href ? "pointer" : "default" }}
                                            >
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
                                        );
                                    })}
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
        </CardWrapper>
    );
};

export default BookingHistory;
