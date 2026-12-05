import React, { useEffect, useMemo, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Chip,
    Divider,
    Grid,
    Link,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    Typography,
} from "@mui/material";
import { useNavigate, useSearchParams } from "react-router-dom";
import api, { pubApi } from "../api";
import config from "../api/config";
import PageContainer from "../components/PageContainer";
import SectionBlock from "../components/SectionBlock";
import { CountdownBadge } from "../components/CountdownTimer";
import ShareLinkQrButton from "../components/ShareLinkQrButton";
import OrdersManageTable from "../components/OrdersManageTable";
import BadmintonSection from "../components/BadmintonSection";
import YogaSection from "../components/YogaSection";
import ProductEditDialog from "../form/ProductEditDialog";
import { getProductMediaSrc, isProductVideo } from "../util/productMedia";
import SaleWindowEditDialog from "../form/SaleWindowEditDialog";
import AdminExtendPlanDialog from "../form/AdminExtendPlanDialog";
import EnvironmentTimeDialog from "../form/EnvironmentTimeDialog";
import { getExportLocale } from "../i18n/exportLocale";
import { useTranslation } from "react-i18next";
import usePolling from "../hooks/usePolling";

const contextPath = "/publiclink";
const ADMIN_ORDER_POLL_MS = 15000;

const EnvironmentDetailPage = () => {
    const [searchParams] = useSearchParams();
    const requestUuid = searchParams.get("requestUuid");
    const [detail, setDetail] = useState(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);
    const [copiedKey, setCopiedKey] = useState("");
    const [extending, setExtending] = useState(false);
    // Seller-side console: the public sale space loaded with the environment's
    // own link token, plus the dialogs and the yoga range list it feeds.
    const [saleSpace, setSaleSpace] = useState(null);
    const [editProduct, setEditProduct] = useState(null);
    const [windowOpen, setWindowOpen] = useState(false);
    const [manageNotice, setManageNotice] = useState("");
    // Week carry-over request handed up by the yoga console: the confirmation
    // dialog prefills its end and the calendar jumps once the save lands.
    const [windowCopyWeek, setWindowCopyWeek] = useState(null);
    const [yogaFocusWeekStart, setYogaFocusWeekStart] = useState("");
    const [extendOpen, setExtendOpen] = useState(false);
    // Which window action the shared time dialog opened for: activate, deactivate
    // or extend. null keeps the dialog closed.
    const [timeAction, setTimeAction] = useState(null);
    const navigate = useNavigate();
    const frontendOrigin = window.location.origin;
    const { t } = useTranslation();

    const addHostToHref = (contextString) => {
        if (!contextString) return "";
        return /^https?:\/\//i.test(contextString)
            ? contextString
            : `${frontendOrigin}${contextString}`;
    };

    const handleCopyLink = (key, value) => {
        const text = addHostToHref(value);
        if (!text) return;
        const markCopied = () => {
            setCopiedKey(key);
            setTimeout(() => setCopiedKey(""), 2000);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard
                .writeText(text)
                .then(markCopied)
                .catch(() => fallbackCopy(text, markCopied));
        } else {
            fallbackCopy(text, markCopied);
        }
    };

    const fallbackCopy = (text, onDone) => {
        const textArea = document.createElement("textarea");
        textArea.value = text;
        textArea.style.position = "fixed";
        textArea.style.opacity = 0;
        document.body.appendChild(textArea);
        textArea.select();
        try {
            document.execCommand("copy");
            onDone();
        } catch (e) {
            console.error("Copy failed", e);
        } finally {
            document.body.removeChild(textArea);
        }
    };

    const handleExtendAuthLink = async () => {
        setExtending(true);
        try {
            const res = await api.post(`${contextPath}/admin/v1/extendAuthLink`, {
                requestUuid: requestUuid,
            });
            setDetail(prev => ({
                ...prev,
                sellerAuthLink: res.data.sellerAuthLink,
                sellerAuthLinkExpire: res.data.sellerAuthLinkExpire,
            }));
        } catch (err) {
            console.error("Failed to extend auth link", err);
        } finally {
            setExtending(false);
        }
    };

    const fetchDetail = async (silent = false) => {
        try {
            if (!silent) setError("");
            const res = await api.get(
                `${contextPath}/admin/v1/getEnvironmentDetail`,
                { params: { requestUuid } }
            );
            setDetail(res.data);
        } catch (err) {
            console.error("Failed to fetch environment detail", err);
            if (!silent) {
                setError(t("environmentDetail.errors.fetchFailed"));
            }
        } finally {
            if (!silent) setLoading(false);
        }
    };

    useEffect(() => {
        if (!requestUuid) {
            setError(t("environmentDetail.errors.noUuid"));
            setLoading(false);
            return;
        }
        fetchDetail();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [requestUuid]);

    // The public link carries the token every token-scoped endpoint needs, so
    // the admin console reuses it instead of minting anything new.
    const token = useMemo(() => {
        const match = /(?:[?&])token=([^&]+)/.exec(detail?.publicLink || "");
        return match ? decodeURIComponent(match[1]) : "";
    }, [detail]);

    useEffect(() => {
        if (!token) return;
        let ignore = false;
        pubApi
            .post("/api/v1/publish/publink", {}, { params: { token, mediaMode: "reference" } })
            .then((res) => {
                if (!ignore) setSaleSpace(res.data);
            })
            .catch((err) => {
                console.error("Failed to load sale space for admin console", err);
            });
        return () => {
            ignore = true;
        };
    }, [token]);

    const productType = saleSpace?.productType || "";
    const isYoga = productType === "YOGA_BOOKING";
    const isBadminton = productType === "BADMINTON_COURT";
    const canEditWindow = saleSpace?.envState === "ACTIVE" && Boolean(saleSpace?.reqUuid);

    // The admin console shows the same order table as the seller view; keep it
    // live for standard environments. Yoga and badminton consoles refresh their
    // own booking data, so they are intentionally excluded here.
    usePolling(
        () => fetchDetail(true),
        ADMIN_ORDER_POLL_MS,
        Boolean(detail) && !isYoga && !isBadminton
    );

    const exportToExcel = async () => {
        if (!requestUuid) return;
        try {
            const response = await pubApi.post(
                "/api/v1/seller/export",
                { requestUUID: requestUuid, locale: getExportLocale() },
                { responseType: "blob" }
            );
            const blob = new Blob(
                [response.data],
                { type: response.headers["content-type"] || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }
            );
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `export-${requestUuid}.xlsx`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            window.URL.revokeObjectURL(url);
        } catch (err) {
            console.error("Export failed", err);
        }
    };

    const handleWindowSaved = async () => {
        const copyWeek = windowCopyWeek;
        setWindowCopyWeek(null);
        setManageNotice(copyWeek ? t("yoga.copyWeek.done") : t("saleWindow.updated"));
        if (copyWeek) {
            setYogaFocusWeekStart(copyWeek.targetStart);
        }
        try {
            await fetchDetail();
        } catch (err) {
            console.error("Failed to refresh after sale window update", err);
        }
    };

    const handleCopyWeekToNextWeek = (copyWeek) => {
        setWindowCopyWeek(copyWeek);
        setWindowOpen(true);
    };

    // A window change can re-mint the public link, so the sale space loaded from
    // the old token has to be dropped before the detail view is refetched.
    const handleTimeSaved = async () => {
        setSaleSpace(null);
        setManageNotice(t("environmentDetail.time.saved"));
        await fetchDetail();
    };

    if (loading) {
        return (
            <PageContainer maxWidth="md">
                <Typography>{t("common.loading")}</Typography>
            </PageContainer>
        );
    }

    if (error) {
        return (
            <PageContainer maxWidth="md">
                <Alert severity="error">{error}</Alert>
                <Button sx={{ mt: 2 }} variant="outlined" onClick={() => navigate("/adminHome")}>
                    {t("environmentDetail.backToAdmin")}
                </Button>
            </PageContainer>
        );
    }

    return (
        <PageContainer maxWidth="md">
            <Stack spacing={3}>
                <SectionBlock
                    title={t("environmentDetail.title")}
                    description={`${t("environmentDetail.subtitle")} ${requestUuid}`}
                    action={
                        <Button variant="outlined" onClick={() => navigate("/adminHome")}>
                            {t("environmentDetail.backToAdmin")}
                        </Button>
                    }
                >
                    <Stack spacing={1.5}>
                        <Stack direction="row" spacing={2} alignItems="center">
                            <Typography variant="subtitle2" sx={{ minWidth: 180 }}>
                                {t("environmentDetail.requestUuid")}
                            </Typography>
                            <Typography variant="body2">{detail?.requestUUID || "\u2014"}</Typography>
                        </Stack>
                        <Stack direction="row" spacing={2} alignItems="center">
                            <Typography variant="subtitle2" sx={{ minWidth: 180 }}>
                                {t("environmentDetail.requestId")}
                            </Typography>
                            <Typography variant="body2">{detail?.requestId || "\u2014"}</Typography>
                        </Stack>
                        <Stack direction="row" spacing={2} alignItems="center">
                            <Typography variant="subtitle2" sx={{ minWidth: 180 }}>
                                {t("environmentDetail.sellerName")}
                            </Typography>
                            <Typography variant="body2">{detail?.sellerName || "\u2014"}</Typography>
                        </Stack>
                        <Stack direction="row" spacing={2} alignItems="center">
                            <Typography variant="subtitle2" sx={{ minWidth: 180 }}>
                                {t("environmentDetail.productName")}
                            </Typography>
                            <Typography variant="body2">{detail?.productName || "\u2014"}</Typography>
                        </Stack>
                        <Stack direction="row" spacing={2} alignItems="center">
                            <Typography variant="subtitle2" sx={{ minWidth: 180 }}>
                                {t("environmentDetail.createdAt")}
                            </Typography>
                            <Typography variant="body2">{detail?.createdAt || "\u2014"}</Typography>
                        </Stack>
                        <Stack direction="row" spacing={2} alignItems="center">
                            <Typography variant="subtitle2" sx={{ minWidth: 180 }}>
                                {t("environmentDetail.createdBy")}
                            </Typography>
                            <Typography variant="body2">{detail?.createdBy || "\u2014"}</Typography>
                        </Stack>
                        <Stack direction="row" spacing={2} alignItems="center">
                            <Typography variant="subtitle2" sx={{ minWidth: 180 }}>
                                {t("environmentDetail.endedAt")}
                            </Typography>
                            <Typography variant="body2">{detail?.endedAt || "\u2014"}</Typography>
                        </Stack>
                        <Stack direction="row" spacing={2} alignItems="center">
                            <Typography variant="subtitle2" sx={{ minWidth: 180 }}>
                                {t("environmentDetail.plannedEndedAt")}
                            </Typography>
                            <Typography variant="body2">
                                {detail?.plannedEndedAt || "\u2014"}
                            </Typography>
                            {detail?.plannedEndedAt && (
                                <CountdownBadge targetDate={detail.plannedEndedAt} />
                            )}
                        </Stack>
                        <Stack direction="row" spacing={2} alignItems="center">
                            <Typography variant="subtitle2" sx={{ minWidth: 180 }}>
                                {t("environmentDetail.status")}
                            </Typography>
                            <Chip
                                size="small"
                                color={detail?.envStatus ? "success" : "default"}
                                label={detail?.envStatus ? t("common.active") : t("common.inactive")}
                                onClick={() => { }}
                                clickable={false}
                            />
                        </Stack>
                        <Stack direction="row" spacing={2} alignItems="center">
                            <Typography variant="subtitle2" sx={{ minWidth: 180 }}>
                                {t("environmentDetail.totalOrders")}
                            </Typography>
                            <Typography variant="body2">{detail?.orderTotal ?? 0}</Typography>
                        </Stack>
                        <Stack direction="row" spacing={2} alignItems="center">
                            <Typography variant="subtitle2" sx={{ minWidth: 180 }}>
                                {t("environmentDetail.totalQuantity")}
                            </Typography>
                            <Typography variant="body2">{detail?.totalProductQuantity ?? 0}</Typography>
                        </Stack>
                        <Stack direction="row" spacing={2} alignItems="center">
                            <Typography variant="subtitle2" sx={{ minWidth: 180 }}>
                                {t("environmentDetail.sellerLink")}
                            </Typography>
                            {detail?.sellerLink ? (
                                <Stack direction="row" spacing={1} alignItems="center">
                                    <Link
                                        href={addHostToHref(detail.sellerLink)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        underline="hover"
                                    >
                                        {t("environmentDetail.openLink")}
                                    </Link>
                                    <Button
                                        size="small"
                                        variant="outlined"
                                        onClick={() =>
                                            handleCopyLink("sellerLink", detail.sellerLink)
                                        }
                                        sx={{ minWidth: 60, fontSize: "0.7rem" }}
                                    >
                                        {copiedKey === "sellerLink" ? t("common.copied") : t("common.copy")}
                                    </Button>
                                </Stack>
                            ) : (
                                <Typography variant="body2">{"\u2014"}</Typography>
                            )}
                        </Stack>
                        <Stack direction="row" spacing={2} alignItems="center">
                            <Typography variant="subtitle2" sx={{ minWidth: 180 }}>
                                {t("environmentDetail.sellerAuthLink")}
                            </Typography>
                            {detail?.sellerAuthLink ? (
                                <Stack direction="row" spacing={1} alignItems="center">
                                    <Link
                                        href={addHostToHref(detail.sellerAuthLink)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        underline="hover"
                                    >
                                        {t("environmentDetail.openLink")}
                                    </Link>
                                    <Button
                                        size="small"
                                        variant="outlined"
                                        onClick={() =>
                                            handleCopyLink("sellerAuth", detail.sellerAuthLink)
                                        }
                                        sx={{ minWidth: 60, fontSize: "0.7rem" }}
                                    >
                                        {copiedKey === "sellerAuth" ? t("common.copied") : t("common.copy")}
                                    </Button>
                                    <Button
                                        size="small"
                                        variant="outlined"
                                        color="warning"
                                        onClick={handleExtendAuthLink}
                                        disabled={extending}
                                        sx={{ minWidth: 90, fontSize: "0.7rem" }}
                                    >
                                        {extending ? t("environmentDetail.extending") : t("environmentDetail.extend15Min")}
                                    </Button>
                                </Stack>
                            ) : (
                                <Typography variant="body2">{"\u2014"}</Typography>
                            )}
                        </Stack>
                        <Stack direction="row" spacing={2} alignItems="center">
                            <Typography variant="subtitle2" sx={{ minWidth: 180 }}>
                                {t("environmentDetail.sellerAuthExpires")}
                            </Typography>
                            <Typography variant="body2">{detail?.sellerAuthLinkExpire || "\u2014"}</Typography>
                        </Stack>
                        <Stack direction="row" spacing={2} alignItems="center">
                            <Typography variant="subtitle2" sx={{ minWidth: 180 }}>
                                {t("environmentDetail.publicLink")}
                            </Typography>
                            {detail?.publicLink ? (
                                <Stack direction="row" spacing={1} alignItems="center">
                                    <Link
                                        href={addHostToHref(detail.publicLink)}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        underline="hover"
                                    >
                                        {t("environmentDetail.openLink")}
                                    </Link>
                                    <Button
                                        size="small"
                                        variant="outlined"
                                        onClick={() =>
                                            handleCopyLink("public", detail.publicLink)
                                        }
                                        sx={{ minWidth: 60, fontSize: "0.7rem" }}
                                    >
                                        {copiedKey === "public" ? t("common.copied") : t("common.copy")}
                                    </Button>
                                    <ShareLinkQrButton url={addHostToHref(detail.publicLink)} />
                                </Stack>
                            ) : (
                                <Typography variant="body2">{"\u2014"}</Typography>
                            )}
                        </Stack>
                    </Stack>
                </SectionBlock>

                {detail?.productPictures && detail.productPictures.length > 0 && (
                    <SectionBlock
                        title={t("environmentDetail.productPictures")}
                        description={t("environmentDetail.productPicturesDesc")}
                    >
                        <Grid container spacing={2}>
                            {detail.productPictures.map((pic, idx) => (
                                <Grid size={{ xs: 6, sm: 4, md: 3 }} key={idx}>
                                    <Box
                                        component={isProductVideo(pic) ? "video" : "img"}
                                        src={getProductMediaSrc(pic)}
                                        alt={pic.title || `product-img-${idx}`}
                                        controls={isProductVideo(pic)}
                                        playsInline={isProductVideo(pic)}
                                        preload="metadata"
                                        sx={{
                                            width: "100%",
                                            aspectRatio: "1 / 1",
                                            objectFit: "cover",
                                            borderRadius: 2,
                                            display: "block",
                                            border: "1px solid",
                                            borderColor: "divider",
                                        }}
                                    />
                                </Grid>
                            ))}
                        </Grid>
                    </SectionBlock>
                )}

                <SectionBlock
                    title={t("environmentDetail.pricing")}
                    description={t("environmentDetail.pricingDesc")}
                >
                    <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 2 }}>
                        <Typography variant="h6">
                            {t("environmentDetail.total")}{" "}
                            {detail?.totalPrice != null
                                ? `${Number(detail.totalPrice).toLocaleString()} ${detail.currency || "VND"}`
                                : "0 VND"}
                        </Typography>
                    </Stack>
                    <Divider sx={{ mb: 2 }} />
                    <TableContainer>
                        <Table size="small" sx={{ minWidth: 480 }}>
                            <TableHead>
                                <TableRow>
                                    <TableCell>{t("environmentDetail.duration")}</TableCell>
                                    <TableCell>{t("environmentDetail.amount")}</TableCell>
                                    <TableCell>{t("environmentDetail.currency")}</TableCell>
                                    <TableCell>{t("environmentDetail.createdAt")}</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {(!detail?.pricings || detail.pricings.length === 0) ? (
                                    <TableRow>
                                        <TableCell colSpan={4} align="center">
                                            {t("environmentDetail.noPricing")}
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    detail.pricings.map((pricing, idx) => (
                                        <TableRow key={idx}>
                                            <TableCell>{pricing.durationHours}</TableCell>
                                            <TableCell>
                                                {Number(pricing.amount).toLocaleString()}
                                            </TableCell>
                                            <TableCell>{pricing.currency}</TableCell>
                                            <TableCell>{pricing.createdAt || "-"}</TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </TableContainer>
                </SectionBlock>

                {detail?.orders && detail.orders.length > 0 && (
                    <SectionBlock
                        title={t("environmentDetail.orders")}
                        description={t("environmentDetail.ordersDesc")}
                    >
                        <OrdersManageTable
                            orders={detail.orders}
                            token={token}
                            onRefresh={fetchDetail}
                        />
                    </SectionBlock>
                )}

                {/* Seller tools: the admin works on any environment through the
                    same actions the seller has on the sale page. */}
                <SectionBlock
                    title={t("environmentDetail.management")}
                    description={t("environmentDetail.managementDesc")}
                >
                    {manageNotice && (
                        <Alert severity="success" sx={{ mb: 1.5 }} onClose={() => setManageNotice("")}>
                            {manageNotice}
                        </Alert>
                    )}
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={1} useFlexGap>
                        {saleSpace?.listProduct?.[0] && (
                            <Button
                                variant="outlined"
                                onClick={() => setEditProduct(saleSpace.listProduct[0])}
                            >
                                {t("publink.editProduct")}
                            </Button>
                        )}
                        {canEditWindow && (
                            <Button variant="outlined" onClick={() => setWindowOpen(true)}>
                                {t("saleWindow.editTitle")}
                            </Button>
                        )}
                        <Button variant="outlined" onClick={exportToExcel}>
                            {t("publink.exportExcel")}
                        </Button>
                        <Button variant="outlined" onClick={() => setExtendOpen(true)}>
                            {t("environmentDetail.extendPlan.action")}
                        </Button>
                        {detail?.envStatus ? (
                            <>
                                <Button
                                    variant="outlined"
                                    color="warning"
                                    onClick={() => setTimeAction("deactivate")}
                                >
                                    {t("environmentDetail.time.deactivate")}
                                </Button>
                                <Button variant="outlined" onClick={() => setTimeAction("extend")}>
                                    {t("environmentDetail.time.extend")}
                                </Button>
                            </>
                        ) : (
                            <Button
                                variant="outlined"
                                color="primary"
                                onClick={() => setTimeAction("activate")}
                            >
                                {t("environmentDetail.time.activate")}
                            </Button>
                        )}
                    </Stack>
                </SectionBlock>

                {isYoga && token && (
                    <SectionBlock
                        title={t("environmentDetail.yogaConsole")}
                        description={t("environmentDetail.yogaConsoleDesc")}
                    >
                        <YogaSection
                            token={token}
                            adminMode
                            saleEndedAt={saleSpace?.plannedEndedAt || detail?.plannedEndedAt}
                            onCopyWeekToNextWeek={handleCopyWeekToNextWeek}
                            focusWeekStart={yogaFocusWeekStart}
                        />
                    </SectionBlock>
                )}

                {isBadminton && token && (
                    <SectionBlock
                        title={t("environmentDetail.badmintonConsole")}
                        description={t("environmentDetail.badmintonConsoleDesc")}
                    >
                        <BadmintonSection token={token} adminMode />
                    </SectionBlock>
                )}
            </Stack>

            <SaleWindowEditDialog
                open={windowOpen}
                adminMode
                suggestedEndValue={windowCopyWeek?.endAt}
                copyWeek={windowCopyWeek}
                environment={{
                    requestUUID: saleSpace?.reqUuid || requestUuid,
                    plannedStartedAt: saleSpace?.plannedStartedAt,
                    plannedEndedAt: saleSpace?.plannedEndedAt || detail?.plannedEndedAt,
                    productName: saleSpace?.listProduct?.[0]?.productName || detail?.productName,
                }}
                onClose={() => {
                    setWindowOpen(false);
                    setWindowCopyWeek(null);
                }}
                onSaved={handleWindowSaved}
            />
            <AdminExtendPlanDialog
                open={extendOpen}
                username={detail?.sellerName}
                onClose={() => setExtendOpen(false)}
                onSaved={fetchDetail}
            />
            <EnvironmentTimeDialog
                open={Boolean(timeAction)}
                action={timeAction || "extend"}
                environment={{
                    requestUUID: detail?.requestUUID || requestUuid,
                    sellerName: detail?.sellerName,
                    productName: detail?.productName,
                    plannedStartedAt: detail?.plannedStartedAt,
                    plannedEndedAt: detail?.plannedEndedAt,
                }}
                onClose={() => setTimeAction(null)}
                onSaved={handleTimeSaved}
            />
            <ProductEditDialog
                product={editProduct}
                token={token}
                requestUuid={requestUuid}
                onClose={() => setEditProduct(null)}
                onSaved={async (productId) => {
                    const res = await pubApi.post("/api/v1/publish/publink", {}, {
                        params: { token, mediaMode: "reference" },
                    });
                    setSaleSpace(res.data);
                    return res.data?.listProduct?.find((p) => p.productId === productId);
                }}
            />
        </PageContainer>
    );
};

export default EnvironmentDetailPage;
