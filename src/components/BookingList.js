import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
    TextField,
    Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import dayjs from "dayjs";
import { pubApi } from "../api";
import { useAuth } from "../AuthContext";
import SectionToggleHeader from "./SectionToggleHeader";

const LIST_PATH = "/api/v1/bookings/product";
const ITEMS_PATH = "/api/v1/bookings/product/items";
const PAGE_SIZE = 50;
// Six body rows, matching the yoga range list viewport.
const VISIBLE_ROWS = 6;
const ROW_HEIGHT = 48;
const SEARCH_DEBOUNCE_MS = 300;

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

const localMatch = (record, needle) => {
    if (!needle) return true;
    const haystack = [
        record.buyerName,
        record.buyerUsername,
        record.itemTitle,
        record.coach,
        record.status,
        record.productName,
    ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
    return haystack.includes(needle.toLowerCase());
};

const RecordCells = ({ record, t }) => (
    <>
        <TableCell sx={{ whiteSpace: "nowrap" }}>{formatBookedAt(record.bookedAt)}</TableCell>
        <TableCell sx={{ whiteSpace: "nowrap" }}>{t(kindLabelKey(record.kind))}</TableCell>
        <TableCell>
            <Stack spacing={0.25}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {record.itemTitle || "\u2014"}
                </Typography>
                {record.serviceDate && (
                    <Typography variant="caption" color="text.secondary">
                        {record.serviceDate} {record.startTime || ""}
                        {record.endTime ? `-${record.endTime}` : ""}
                    </Typography>
                )}
            </Stack>
        </TableCell>
        <TableCell>{record.coach || "\u2014"}</TableCell>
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
    </>
);

/**
 * The product page's booking list. Collapsed by default so first paint fires no
 * request; expanding loads the page's rows. The owner sees buyers grouped by
 * display name (a group expands into that buyer's bookings); any other signed-in
 * account sees only their own rows for this product. Guests get a sign-in hint
 * and no request is made.
 */
const BookingList = ({ token }) => {
    const { t } = useTranslation();
    const { isAuthenticated } = useAuth();

    const [open, setOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [data, setData] = useState(null);
    const [search, setSearch] = useState("");
    const [serverQuery, setServerQuery] = useState("");
    const [expandedKey, setExpandedKey] = useState("");
    const [items, setItems] = useState([]);
    const [itemsLoading, setItemsLoading] = useState(false);
    const [itemsError, setItemsError] = useState("");
    const staleRef = useRef(false);

    const sellerView = Boolean(data?.sellerView);

    const load = useCallback(async (q) => {
        if (!token || !isAuthenticated) return;
        setLoading(true);
        setError("");
        try {
            const res = await pubApi.post(LIST_PATH, {
                token,
                page: 1,
                size: PAGE_SIZE,
                q: q || undefined,
            });
            setData(res.data || null);
            staleRef.current = false;
        } catch (err) {
            console.error("Booking list load failed", err);
            setError(err?.response?.data?.errorMessage || t("booking.errors.load"));
        } finally {
            setLoading(false);
        }
    }, [token, isAuthenticated, t]);

    // Expanding the section triggers the first load; collapsing keeps the data
    // but a later refresh of another part of the page marks it stale.
    const toggleOpen = () => {
        setOpen((prev) => {
            const next = !prev;
            if (next && (staleRef.current || !data)) {
                load(serverQuery);
            }
            return next;
        });
    };

    // Server fallback: only when the local filter finds nothing and the visitor
    // actually typed something. Debounced so typing does not hammer the API.
    const localResult = useMemo(() => {
        if (!data) return null;
        const needle = search.trim();
        if (!needle) return data;
        if (data.sellerView) {
            const groups = (data.groups || []).filter((group) => {
                if ((group.displayName || "").toLowerCase().includes(needle.toLowerCase())) return true;
                return (group.records || []).some((r) => localMatch(r, needle));
            });
            return { ...data, groups };
        }
        return { ...data, records: (data.records || []).filter((r) => localMatch(r, needle)) };
    }, [data, search]);

    useEffect(() => {
        if (!open || !data) return undefined;
        const needle = search.trim();
        if (!needle) return undefined;
        const noLocalMatch = data.sellerView
            ? !(data.groups || []).some((g) => (g.displayName || "").toLowerCase().includes(needle.toLowerCase())
                || (g.records || []).some((r) => localMatch(r, needle)))
            : !(data.records || []).some((r) => localMatch(r, needle));
        if (!noLocalMatch) return undefined;
        const timer = setTimeout(() => {
            setServerQuery(needle);
            load(needle);
        }, SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [open, data, search, load]);

    const openGroup = async (group) => {
        if (expandedKey === group.key) {
            setExpandedKey("");
            return;
        }
        setExpandedKey(group.key);
        setItems(group.records || []);
        setItemsError("");
        if ((group.records || []).length >= group.total) {
            return;
        }
        setItemsLoading(true);
        try {
            const res = await pubApi.post(ITEMS_PATH, {
                token,
                groupKey: group.key,
                page: 1,
                size: PAGE_SIZE,
            });
            setItems(res.data?.records || []);
        } catch (err) {
            console.error("Booking group load failed", err);
            setItemsError(err?.response?.data?.errorMessage || t("booking.errors.load"));
        } finally {
            setItemsLoading(false);
        }
    };

    const clearedSearch = () => {
        setSearch("");
        setServerQuery("");
        load("");
    };

    const records = localResult?.records || [];
    const groups = localResult?.groups || [];
    const maxHeight = `calc(${VISIBLE_ROWS} * ${ROW_HEIGHT}px + 52px)`;

    return (
        <Box>
            {/* The section title is the control: clicking "Booking list" opens
                or closes the table, with the chevron showing the state. */}
            <SectionToggleHeader
                title={t("booking.title")}
                open={open}
                onToggle={toggleOpen}
                meta={open && data
                    ? (sellerView
                        ? t("booking.groupTotal", { count: data.total })
                        : t("booking.recordTotal", { count: data.total }))
                    : null}
                sx={{ mb: open ? 1.5 : 0 }}
            />

            {open && !isAuthenticated && (
                <Alert severity="info">{t("booking.signInHint")}</Alert>
            )}

            {open && isAuthenticated && (
                <Stack spacing={1.5}>
                    {error && <Alert severity="error" onClose={() => setError("")}>{error}</Alert>}
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }} useFlexGap>
                        <TextField
                            size="small"
                            label={t("booking.searchPlaceholder")}
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            autoComplete="off"
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            sx={{ minWidth: { xs: 0, sm: 260 } }}
                        />
                        {serverQuery && (
                            <Button size="small" onClick={clearedSearch}>
                                {t("booking.clearSearch")}
                            </Button>
                        )}
                    </Stack>

                    {loading && (
                        <Stack direction="row" spacing={1} alignItems="center" sx={{ py: 2 }}>
                            <CircularProgress size={18} />
                            <Typography variant="body2" color="text.secondary">{t("common.loading")}</Typography>
                        </Stack>
                    )}

                    {!loading && localResult && sellerView && groups.length === 0 && (
                        <Typography variant="body2" color="text.secondary">{t("booking.empty")}</Typography>
                    )}
                    {!loading && localResult && !sellerView && records.length === 0 && (
                        <Typography variant="body2" color="text.secondary">{t("booking.emptySelf")}</Typography>
                    )}

                    {!loading && sellerView && groups.length > 0 && (
                        <TableContainer sx={{ overflowX: "auto", maxHeight, overscrollBehavior: "contain" }}>
                            <Table size="small" stickyHeader sx={{ minWidth: 760 }}>
                                <TableHead>
                                    <TableRow>
                                        <TableCell>{t("booking.buyer")}</TableCell>
                                        <TableCell>{t("booking.account")}</TableCell>
                                        <TableCell align="center">{t("booking.count")}</TableCell>
                                        <TableCell>{t("booking.item")}</TableCell>
                                        <TableCell align="right">{t("booking.action")}</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {groups.map((group) => {
                                        const latest = (group.records || [])[0];
                                        const expanded = expandedKey === group.key;
                                        return (
                                            <React.Fragment key={group.key}>
                                                <TableRow hover>
                                                    <TableCell sx={{ whiteSpace: "nowrap" }}>{group.displayName}</TableCell>
                                                    <TableCell>
                                                        <Chip
                                                            size="small"
                                                            color={group.hasAccount ? "primary" : "default"}
                                                            label={group.hasAccount ? t("booking.account") : t("booking.guest")}
                                                            onClick={() => { }}
                                                            clickable={false}
                                                        />
                                                    </TableCell>
                                                    <TableCell align="center">{group.total}</TableCell>
                                                    <TableCell>{latest?.itemTitle || "\u2014"}</TableCell>
                                                    <TableCell align="right">
                                                        <Button size="small" variant="outlined" onClick={() => openGroup(group)}>
                                                            {expanded ? t("booking.hide", { count: group.total }) : t("booking.view", { count: group.total })}
                                                        </Button>
                                                    </TableCell>
                                                </TableRow>
                                                {expanded && (
                                                    <TableRow>
                                                        <TableCell colSpan={5} sx={{ p: 0, bgcolor: "action.hover" }}>
                                                            {itemsError && <Alert severity="error">{itemsError}</Alert>}
                                                            {itemsLoading && (
                                                                <Stack direction="row" spacing={1} alignItems="center" sx={{ p: 2 }}>
                                                                    <CircularProgress size={16} />
                                                                    <Typography variant="body2">{t("common.loading")}</Typography>
                                                                </Stack>
                                                            )}
                                                            {!itemsLoading && (
                                                                <>
                                                                    <Table size="small">
                                                                        <TableHead>
                                                                            <TableRow>
                                                                                <TableCell>{t("booking.bookedAt")}</TableCell>
                                                                                <TableCell>{t("booking.type")}</TableCell>
                                                                                <TableCell>{t("booking.item")}</TableCell>
                                                                                <TableCell>{t("booking.coach")}</TableCell>
                                                                                <TableCell align="center">{t("booking.quantity")}</TableCell>
                                                                                <TableCell>{t("booking.status")}</TableCell>
                                                                                <TableCell>{t("booking.paid")}</TableCell>
                                                                            </TableRow>
                                                                        </TableHead>
                                                                        <TableBody>
                                                                            {items.map((record) => (
                                                                                <TableRow key={`${record.kind}-${record.recordId}`}>
                                                                                    <RecordCells record={record} t={t} />
                                                                                </TableRow>
                                                                            ))}
                                                                        </TableBody>
                                                                    </Table>
                                                                    {group.total > items.length && (
                                                                        <Typography variant="caption" color="text.secondary" sx={{ display: "block", p: 1 }}>
                                                                            {t("booking.showingOf", { shown: items.length, total: group.total })}
                                                                        </Typography>
                                                                    )}
                                                                </>
                                                            )}
                                                        </TableCell>
                                                    </TableRow>
                                                )}
                                            </React.Fragment>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    )}

                    {!loading && !sellerView && records.length > 0 && (
                        <TableContainer sx={{ overflowX: "auto", maxHeight, overscrollBehavior: "contain" }}>
                            <Table size="small" stickyHeader sx={{ minWidth: 820 }}>
                                <TableHead>
                                    <TableRow>
                                        <TableCell>{t("booking.bookedAt")}</TableCell>
                                        <TableCell>{t("booking.type")}</TableCell>
                                        <TableCell>{t("booking.item")}</TableCell>
                                        <TableCell>{t("booking.coach")}</TableCell>
                                        <TableCell align="center">{t("booking.quantity")}</TableCell>
                                        <TableCell>{t("booking.status")}</TableCell>
                                        <TableCell>{t("booking.paid")}</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {records.map((record) => (
                                        <TableRow key={`${record.kind}-${record.recordId}`}>
                                            <RecordCells record={record} t={t} />
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    )}
                </Stack>
            )}
        </Box>
    );
};

export default BookingList;
