import React, { useCallback, useEffect, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    MenuItem,
    Pagination,
    Stack,
    Tab,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    Tabs,
    TextField,
    Typography,
} from "@mui/material";
import { Link as RouterLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import PageContainer from "../components/PageContainer";
import SectionBlock from "../components/SectionBlock";
import { fetchAdminPosts, fetchAdminRequests, restorePost } from "../api/newsApi";
import { formatCommentDateTime } from "../util/commentFormat";
import { newsErrorMessage } from "../util/newsErrors";

const STATUS_COLOR = {
    PENDING: "warning",
    FULFILLED_EDIT: "success",
    FULFILLED_DELETE: "success",
    TERMINATED_BY_DELETE: "default",
    AUTO_DELETED: "error",
};

const DELIVERY_COLOR = {
    DELIVERED: "success",
    PARTIAL: "warning",
    FAILED: "error",
    PENDING: "info",
    UNKNOWN: "default",
};

const STATUS_OPTIONS = ["", "PENDING", "FULFILLED_EDIT", "FULFILLED_DELETE", "TERMINATED_BY_DELETE", "AUTO_DELETED"];
const ACTION_OPTIONS = ["", "EDIT", "DELETE"];
const DELETED_OPTIONS = ["ALL", "LIVE", "DELETED"];

const cellSx = { whiteSpace: "nowrap", fontSize: "0.8rem" };

/**
 * Administrator post management (route /admin/news): the moderation log and the
 * live/deleted post list, side by side in two tabs.
 *
 * The request log answers "what was asked, of whom, and what happened" — the
 * requested action and reason, the poster, the requesting administrator, the
 * deadline, who completed it (poster or system, which is why actorKind is
 * shown) and whether notification/chat/email actually reached them.
 *
 * The post list exists for the one thing the log cannot cover: a post the
 * poster deleted without any request. Those are exactly the rows an
 * administrator needs to find inside the 24 hour restore window, so the list
 * includes deleted posts and offers Restore where the server says it is still
 * possible.
 */
const AdminNewsManagementPage = () => {
    const { t } = useTranslation();

    const [tab, setTab] = useState(0);
    const [status, setStatus] = useState("");
    const [action, setAction] = useState("");
    const [deleted, setDeleted] = useState("ALL");
    const [author, setAuthor] = useState("");
    const [page, setPage] = useState(1);

    const [requests, setRequests] = useState({ items: [], totalPages: 0, totalElements: 0 });
    const [posts, setPosts] = useState({ posts: [], totalPages: 0, totalElements: 0 });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [working, setWorking] = useState("");

    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            if (tab === 0) {
                const { data } = await fetchAdminRequests({
                    status: status || undefined,
                    action: action || undefined,
                    page,
                });
                setRequests({
                    items: data?.items || [],
                    totalPages: data?.totalPages || 0,
                    totalElements: data?.totalElements || 0,
                });
            } else {
                const { data } = await fetchAdminPosts({
                    deleted,
                    author: author.trim() || undefined,
                    page,
                });
                setPosts({
                    posts: data?.posts || [],
                    totalPages: data?.totalPages || 0,
                    totalElements: data?.totalElements || 0,
                });
            }
        } catch (e) {
            setError(newsErrorMessage(e, t, "news.errors.load"));
        } finally {
            setLoading(false);
        }
    }, [tab, status, action, deleted, author, page, t]);

    useEffect(() => {
        load();
    }, [load]);

    const resetTo = (setter, value) => {
        setter(value);
        setPage(1);
    };

    const restore = async (post) => {
        if (!window.confirm(t("news.admin.restoreConfirm"))) return;
        setWorking(post.uuid);
        setError("");
        try {
            await restorePost(post.uuid, {
                deletionGeneration: post.deletionGeneration,
                expectedVersion: post.version,
            });
            await load();
        } catch (e) {
            setError(newsErrorMessage(e, t));
        } finally {
            setWorking("");
        }
    };

    const totalPages = tab === 0 ? requests.totalPages : posts.totalPages;

    return (
        <PageContainer maxWidth="lg">
            <Stack spacing={3}>
                <SectionBlock
                    title={t("news.admin.title")}
                    description={t("news.admin.subtitle")}
                    action={
                        <Button variant="outlined" onClick={load} disabled={loading}>
                            {t("news.admin.refresh")}
                        </Button>
                    }
                >
                    <Tabs
                        value={tab}
                        onChange={(event, value) => {
                            setTab(value);
                            setPage(1);
                        }}
                        variant="scrollable"
                        scrollButtons="auto"
                        allowScrollButtonsMobile
                    >
                        <Tab label={t("news.admin.tabRequests")} />
                        <Tab label={t("news.admin.tabPosts")} />
                    </Tabs>

                    {error ? (
                        <Alert severity="error" onClose={() => setError("")}>
                            {error}
                        </Alert>
                    ) : null}

                    {tab === 0 ? (
                        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} flexWrap="wrap" useFlexGap>
                            <TextField
                                select
                                size="small"
                                label={t("news.admin.filterStatus")}
                                value={status}
                                onChange={(event) => resetTo(setStatus, event.target.value)}
                                sx={{ minWidth: 180 }}
                            >
                                {STATUS_OPTIONS.map((option) => (
                                    <MenuItem key={option || "any"} value={option}>
                                        {option ? t(`news.status.${option}`) : t("news.admin.any")}
                                    </MenuItem>
                                ))}
                            </TextField>
                            <TextField
                                select
                                size="small"
                                label={t("news.admin.filterAction")}
                                value={action}
                                onChange={(event) => resetTo(setAction, event.target.value)}
                                sx={{ minWidth: 160 }}
                            >
                                {ACTION_OPTIONS.map((option) => (
                                    <MenuItem key={option || "any"} value={option}>
                                        {option === "EDIT"
                                            ? t("news.moderation.actionEdit")
                                            : option === "DELETE"
                                                ? t("news.moderation.actionDelete")
                                                : t("news.admin.any")}
                                    </MenuItem>
                                ))}
                            </TextField>
                        </Stack>
                    ) : (
                        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} flexWrap="wrap" useFlexGap>
                            <TextField
                                select
                                size="small"
                                label={t("news.admin.filterDeleted")}
                                value={deleted}
                                onChange={(event) => resetTo(setDeleted, event.target.value)}
                                sx={{ minWidth: 160 }}
                            >
                                {DELETED_OPTIONS.map((option) => (
                                    <MenuItem key={option} value={option}>
                                        {option === "LIVE"
                                            ? t("news.admin.live")
                                            : option === "DELETED"
                                                ? t("news.admin.deletedOnly")
                                                : t("news.admin.all")}
                                    </MenuItem>
                                ))}
                            </TextField>
                            <TextField
                                size="small"
                                label={t("news.admin.authorFilter")}
                                value={author}
                                onChange={(event) => resetTo(setAuthor, event.target.value)}
                                autoComplete="off"
                                sx={{ minWidth: 220 }}
                            />
                        </Stack>
                    )}

                    {loading ? (
                        <Typography variant="body2" color="text.secondary">
                            {t("news.loading")}
                        </Typography>
                    ) : tab === 0 ? (
                        requests.items.length === 0 ? (
                            <Typography variant="body2" color="text.secondary">
                                {t("news.admin.empty")}
                            </Typography>
                        ) : (
                            <TableContainer sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2 }}>
                                <Table size="small" sx={{ minWidth: 900 }}>
                                    <TableHead>
                                        <TableRow>
                                            <TableCell>{t("news.admin.post")}</TableCell>
                                            <TableCell>{t("news.admin.action")}</TableCell>
                                            <TableCell>{t("news.admin.status")}</TableCell>
                                            <TableCell>{t("news.admin.poster")}</TableCell>
                                            <TableCell>{t("news.admin.requestedBy")}</TableCell>
                                            <TableCell>{t("news.admin.deadline")}</TableCell>
                                            <TableCell>{t("news.admin.completedBy")}</TableCell>
                                            <TableCell>{t("news.admin.delivery")}</TableCell>
                                        </TableRow>
                                    </TableHead>
                                    <TableBody>
                                        {requests.items.map((row) => (
                                            <TableRow key={row.uuid} hover>
                                                <TableCell sx={{ ...cellSx, maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis" }}>
                                                    <Stack spacing={0.5}>
                                                        <Box
                                                            component={RouterLink}
                                                            to={`/news/${row.postUuid}`}
                                                            sx={{ color: "primary.main", textDecoration: "none", fontWeight: 600 }}
                                                        >
                                                            {row.postTitle || row.postUuid}
                                                        </Box>
                                                        {row.postDeleted ? (
                                                            <Chip size="small" color="error" variant="outlined" label={t("news.admin.deletedOnly")} sx={{ alignSelf: "flex-start" }} />
                                                        ) : null}
                                                    </Stack>
                                                </TableCell>
                                                <TableCell sx={cellSx}>
                                                    {row.action === "DELETE"
                                                        ? t("news.moderation.actionDelete")
                                                        : t("news.moderation.actionEdit")}
                                                    {row.reason ? (
                                                        <Typography variant="caption" color="text.secondary" sx={{ display: "block", whiteSpace: "normal" }}>
                                                            {row.reason}
                                                        </Typography>
                                                    ) : null}
                                                </TableCell>
                                                <TableCell sx={cellSx}>
                                                    <Chip
                                                        size="small"
                                                        color={STATUS_COLOR[row.status] || "default"}
                                                        label={t(`news.status.${row.status}`, { defaultValue: row.status || "\u2014" })}
                                                    />
                                                </TableCell>
                                                <TableCell sx={cellSx}>{row.authorUsername || "\u2014"}</TableCell>
                                                <TableCell sx={cellSx}>{row.requestedBy || "\u2014"}</TableCell>
                                                <TableCell sx={cellSx}>{formatCommentDateTime(row.deadlineAt) || "\u2014"}</TableCell>
                                                <TableCell sx={cellSx}>
                                                    {row.executedAt
                                                        ? t("news.admin.bySystem", { when: formatCommentDateTime(row.executedAt) })
                                                        : row.completedBy
                                                            ? `${row.completedBy} · ${row.completedActorKind || "\u2014"}`
                                                            : "\u2014"}
                                                </TableCell>
                                                <TableCell sx={cellSx}>
                                                    <Chip
                                                        size="small"
                                                        variant="outlined"
                                                        color={DELIVERY_COLOR[row.deliveryStatus] || "default"}
                                                        label={t(`news.delivery.${row.deliveryStatus}`, {
                                                            defaultValue: row.deliveryStatus || "UNKNOWN",
                                                        })}
                                                    />
                                                </TableCell>
                                            </TableRow>
                                        ))}
                                    </TableBody>
                                </Table>
                            </TableContainer>
                        )
                    ) : posts.posts.length === 0 ? (
                        <Typography variant="body2" color="text.secondary">
                            {t("news.admin.empty")}
                        </Typography>
                    ) : (
                        <TableContainer sx={{ border: "1px solid", borderColor: "divider", borderRadius: 2 }}>
                            <Table size="small" sx={{ minWidth: 900 }}>
                                <TableHead>
                                    <TableRow>
                                        <TableCell>{t("news.admin.post")}</TableCell>
                                        <TableCell>{t("news.admin.type")}</TableCell>
                                        <TableCell>{t("news.admin.author")}</TableCell>
                                        <TableCell>{t("news.admin.created")}</TableCell>
                                        <TableCell>{t("news.admin.lastEdit")}</TableCell>
                                        <TableCell>{t("news.admin.deleted")}</TableCell>
                                        <TableCell>{t("news.admin.actions")}</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {posts.posts.map((row) => (
                                        <TableRow key={row.uuid} hover>
                                            <TableCell sx={{ ...cellSx, maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis" }}>
                                                <Box
                                                    component={RouterLink}
                                                    to={`/news/${row.uuid}`}
                                                    sx={{ color: "primary.main", textDecoration: "none", fontWeight: 600 }}
                                                >
                                                    {row.title || row.uuid}
                                                </Box>
                                            </TableCell>
                                            <TableCell sx={cellSx}>{row.type || "\u2014"}</TableCell>
                                            <TableCell sx={cellSx}>{row.authorUsername || "\u2014"}</TableCell>
                                            <TableCell sx={cellSx}>{formatCommentDateTime(row.createdAt) || "\u2014"}</TableCell>
                                            <TableCell sx={cellSx}>
                                                {row.editedAt
                                                    ? `${formatCommentDateTime(row.editedAt)} · ${row.lastEditedBy || "\u2014"}`
                                                    : "\u2014"}
                                            </TableCell>
                                            <TableCell sx={{ ...cellSx, whiteSpace: "normal", maxWidth: 280 }}>
                                                {row.deleted ? (
                                                    <Stack spacing={0.25}>
                                                        <Typography variant="caption" color="text.secondary">
                                                            {formatCommentDateTime(row.deletedAt)} · {row.deletedActorKind || "\u2014"}
                                                        </Typography>
                                                        <Typography variant="body2">{row.deletionReason || "\u2014"}</Typography>
                                                    </Stack>
                                                ) : (
                                                    "\u2014"
                                                )}
                                            </TableCell>
                                            <TableCell sx={cellSx}>
                                                {row.deleted && row.canRestore ? (
                                                    <Button
                                                        size="small"
                                                        variant="outlined"
                                                        onClick={() => restore(row)}
                                                        disabled={working === row.uuid}
                                                    >
                                                        {t("news.restore")}
                                                    </Button>
                                                ) : (
                                                    "\u2014"
                                                )}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </TableContainer>
                    )}

                    {totalPages > 1 ? (
                        <Stack spacing={1} alignItems="center">
                            <Pagination
                                count={totalPages}
                                page={Math.min(page, totalPages)}
                                onChange={(event, value) => setPage(value)}
                                color="primary"
                                shape="rounded"
                                showFirstButton
                                showLastButton
                                siblingCount={0}
                                boundaryCount={1}
                            />
                            <Typography variant="caption" color="text.secondary">
                                {t("news.pageOf", { page, pages: totalPages, size: 20 })}
                            </Typography>
                        </Stack>
                    ) : null}
                </SectionBlock>
            </Stack>
        </PageContainer>
    );
};

export default AdminNewsManagementPage;
