import React, { useEffect, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Card,
    CardContent,
    Chip,
    CircularProgress,
    Grid,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import { useLocation, useNavigate } from "react-router-dom";
import { pubApi } from "../api/index";
import { useAuth } from "../AuthContext";
import PageContainer from "../components/PageContainer";
import SectionBlock from "../components/SectionBlock";
import CardWrapper from "../components/CardWrapper";
import CommentSection from "../components/comment/CommentSection";
import { CountdownChip } from "../components/CountdownTimer";
import YogaSection from "../components/YogaSection";
import BadmintonSection from "../components/BadmintonSection";
import EnvironmentTransferCard from "../components/EnvironmentTransferCard";
import ShareLinkQrButton from "../components/ShareLinkQrButton";
import ProductTitleEditor from "../components/ProductTitleEditor";
import SaleWindowEditDialog from "../form/SaleWindowEditDialog";
import ProductEditDialog from "../form/ProductEditDialog";
import OrdersManageTable from "../components/OrdersManageTable";
import { useTranslation } from "react-i18next";
import { getExportLocale } from "../i18n/exportLocale";

const PublinkPage = () => {
    const location = useLocation();
    const navigate = useNavigate();
    const queryParams = new URLSearchParams(location.search);
    const token = queryParams.get("token");

    const [saleSpace, setSaleSpace] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const { userRole } = useAuth();
    const { t } = useTranslation();

    // Order form state
    const [buyerName, setBuyerName] = useState("");
    const [orderAmount, setOrderAmount] = useState(1);
    const [orderNote, setOrderNote] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [orderSuccess, setOrderSuccess] = useState("");

    // Product edit state: the dialog owns the form, this only tracks which
    // product is open.
    const [editProduct, setEditProduct] = useState(null);

    // Sale window editing. One link is one environment, so every displayed
    // time - the header chip, the planned end caption, the badge on a product
    // image - opens this single dialog.
    const [windowOpen, setWindowOpen] = useState(false);
    const [windowNotice, setWindowNotice] = useState("");
    // Non-null while the dialog confirms a "copy this week's classes to next
    // week" request: yoga classes repeat weekly, so the action extends the sale
    // end to cover the target week instead of duplicating the classes.
    const [windowCopyWeek, setWindowCopyWeek] = useState(null);
    // Window start the yoga calendar jumps to once that extension is saved.
    const [yogaFocusWeekStart, setYogaFocusWeekStart] = useState("");
    // Inline product-title rename (the same title-only API the lists use).
    const [titleNotice, setTitleNotice] = useState("");
    const [linkCopied, setLinkCopied] = useState(false);

    useEffect(() => {
        if (!token) {
            setError(t("publink.errors.missingToken"));
            setLoading(false);
            return;
        }

        pubApi
            .post("/api/v1/publish/publink", {}, { params: { token } })
            .then((response) => {
                setSaleSpace(response.data);
                setLoading(false);
            })
            .catch((err) => {
                console.error("Failed to fetch sale space:", err);
                setError(
                    err?.response?.data?.message ||
                    t("publink.errors.unableToLoad")
                );
                setLoading(false);
            });
    }, [token]);

    const handlePlaceOrder = async (e) => {
        e.preventDefault();
        setOrderSuccess("");
        setSubmitting(true);

        try {
            const orderRequest = {
                token,
                buyerName,
                amount: orderAmount,
                note: orderNote,
            };

            const response = await pubApi.post("/api/v1/publish/order", orderRequest);
            if (response.status === 200) {
                setOrderSuccess(t("publink.success.orderPlaced"));
                setBuyerName("");
                setOrderAmount(1);
                setOrderNote("");
                // Refresh data to show new order
                const refreshResponse = await pubApi.post("/api/v1/publish/publink", {}, {
                    params: { token },
                });
                setSaleSpace(refreshResponse.data);
            }
        } catch (err) {
            console.error("Order failed:", err);
            setError(
                err?.response?.data?.message || t("publink.errors.orderFailed")
            );
        } finally {
            setSubmitting(false);
        }
    };

    const refreshSaleSpace = async () => {
        const refreshResponse = await pubApi.post("/api/v1/publish/publink", {}, {
            params: { token },
        });
        setSaleSpace(refreshResponse.data);
        return refreshResponse.data;
    };

    const fallbackCopy = (text, onDone) => {
        const textArea = document.createElement("textarea");
        textArea.value = text;
        textArea.style.position = "fixed";
        textArea.style.opacity = "0";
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

    /**
     * The buyer-facing address of this link. The stored publicLink is the token
     * the server re-mints whenever the sale is extended, so it is preferred
     * over the browser address, which still carries the old token.
     */
    const buildShareUrl = () => {
        const currentToken = saleSpace?.publicLink || token;
        if (!currentToken) {
            return window.location.href;
        }
        return `${window.location.origin}${window.location.pathname}?token=${encodeURIComponent(currentToken)}`;
    };

    const handleShareLink = () => {
        const text = buildShareUrl();
        const markCopied = () => {
            setLinkCopied(true);
            setTimeout(() => setLinkCopied(false), 2000);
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

    /** Shaped like a seller list row so the shared dialog needs no variants. */
    const buildWindowEnvironment = () => ({
        requestUUID: saleSpace?.reqUuid,
        plannedStartedAt: saleSpace?.plannedStartedAt,
        plannedEndedAt: saleSpace?.plannedEndedAt,
        productName: saleSpace?.listProduct?.[0]?.productName,
    });

    // The refreshed payload carries both the new closing time and, after an
    // extension, the re-minted token the share button then hands out.
    const handleSaveProductTitle = async (productId, title) => {
        // The page is opened by the seller through their own link, by an admin
        // reviewing the environment, or by the seller while the token-claim
        // seller check fails; each role has its own title endpoint. Ownership is
        // enforced server-side either way.
        const sellerCaller =
            Boolean(saleSpace?.isSellerView) ||
            String(userRole || "").toLowerCase() === "seller";
        const path = sellerCaller
            ? "/api/v1/seller/product/title"
            : "/admin/v1/product/title";
        const response = await pubApi.post(path, { productId, title });
        return response.data?.productName || title;
    };

    const handleProductTitleSaved = async () => {
        setTitleNotice(t("productTitle.saved"));
        try {
            await refreshSaleSpace();
        } catch (err) {
            console.error("Failed to refresh after product title update", err);
        }
    };

    const openWindowEditor = () => {
        setWindowCopyWeek(null);
        setWindowOpen(true);
    };

    const closeWindowEditor = () => {
        setWindowOpen(false);
        setWindowCopyWeek(null);
    };

    /** Yoga "copy this week to next week": prefill the target week's end. */
    const handleCopyWeekToNextWeek = (copyWeek) => {
        setWindowCopyWeek(copyWeek);
        setWindowOpen(true);
    };

    const handleWindowSaved = async () => {
        const copyWeek = windowCopyWeek;
        setWindowCopyWeek(null);
        if (copyWeek) {
            setWindowNotice(t("yoga.copyWeek.done"));
            setYogaFocusWeekStart(copyWeek.targetStart);
        } else {
            setWindowNotice(t("saleWindow.updated"));
        }
        try {
            await refreshSaleSpace();
        } catch (err) {
            console.error("Failed to refresh after sale window update", err);
        }
    };

    const handleOpenEdit = (product) => {
        setEditProduct(product);
    };

    if (loading) {
        return (
            <PageContainer maxWidth="md">
                <Stack
                    direction="row"
                    spacing={1.5}
                    alignItems="center"
                    justifyContent="center"
                    sx={{ py: 8 }}
                >
                    <CircularProgress size={20} />
                    <Typography variant="body2" color="text.secondary">
                        {t("common.loading")}
                    </Typography>
                </Stack>
            </PageContainer>
        );
    }

    if (error || !saleSpace) {
        return (
            <PageContainer maxWidth="sm">
                <CardWrapper>
                    <Alert severity="error">
                        {error || t("publink.errors.notFound")}
                    </Alert>
                </CardWrapper>
            </PageContainer>
        );
    }

    const isSeller = Boolean(saleSpace.isSellerView);
    const roleLower = String(userRole || "").toLowerCase();
    const isAdmin = roleLower === "admin";
    // The title pencil is for the seller who owns the link and for an admin
    // reviewing it. A signed-in seller still gets it when the token-claim
    // owner check reports false; the title API re-checks ownership and refuses
    // a product that belongs to another seller.
    const canEditTitle = isSeller || isAdmin || roleLower === "seller";
    const canManageOrders = isSeller || isAdmin;
    const isEnvStateActive = saleSpace.envState === "ACTIVE";
    // A window that has not opened yet still reports ACTIVE - the row is only
    // flipped closed by the hourly job - so the order form is gated on the
    // server-computed flag as well, matching what the backend refuses at order
    // time. The server decides it against DB time, not the browser clock.
    const isScheduled = Boolean(saleSpace.notStartedYet);
    const isYoga = saleSpace.productType === "YOGA_BOOKING";
    const isBadminton = saleSpace.productType === "BADMINTON_COURT";
    // Header artwork: the first picture of the displayed product, whatever the
    // product type. It fills the middle slot of the header at the same width
    // as the transfer card and never adds height of its own.
    const firstProductPic = saleSpace.listProduct?.[0]?.listPicProMap?.[0] || null;
    // Only the seller edits the window, and only while it runs: the server
    // refuses a sale that is already closed, and an admin has no role for the
    // seller-only endpoint anyway.
    const canEditWindow = isSeller && isEnvStateActive && Boolean(saleSpace.reqUuid);
    // The seller attaches one of their own accounts, an admin one of the
    // admin's own; the backend checks ownership either way.
    const canManageTransfer = (isSeller || isAdmin) && Boolean(saleSpace.reqUuid);

    const exportToExcel = async () => {
        const requestUUID = saleSpace.reqUuid;
        if (!requestUUID) return;
        try {
            const response = await pubApi.post(
                "/api/v1/seller/export",
                { requestUUID, locale: getExportLocale() },
                { responseType: "blob" }
            );
            const blob = new Blob(
                [response.data],
                { type: response.headers["content-type"] || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }
            );
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `export-${requestUUID}.xlsx`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            window.URL.revokeObjectURL(url);
        } catch (err) {
            console.error("Export failed", err);
        }
    };

    return (
        <PageContainer maxWidth="lg">
            <Stack spacing={3}>
                {/* Header: yoga/badminton pages carry a single product whose name
                    would otherwise stay hidden below the fold, so it is appended
                    to the space title. */}
                <SectionBlock
                    title={`${t("publink.saleSpace")} ${saleSpace.sellerFullName || ""}${(isYoga || isBadminton) && saleSpace.listProduct?.[0]?.productName
                        ? ` - ${saleSpace.listProduct[0].productName}`
                        : ""
                        }`}
                    description={
                        isSeller
                            ? t("publink.sellerView")
                            : t("publink.buyerView")
                    }
                    action={
                        isSeller ? (
                            <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
                                <Button variant="outlined" onClick={handleShareLink}>
                                    {linkCopied ? t("common.copied") : t("publink.shareLink")}
                                </Button>
                                <ShareLinkQrButton url={buildShareUrl()} />
                                <Button variant="contained" color="success" onClick={exportToExcel}>
                                    {t("publink.exportExcel")}
                                </Button>
                            </Stack>
                        ) : null
                    }
                >
                    {/* Header body: status and dates on the left, the transfer
                        account in a narrow bottom-right slot beside them. The
                        card only takes the height its own content needs. */}
                    <Stack
                        direction={{ xs: "column", md: "row" }}
                        spacing={2}
                        alignItems={{ xs: "stretch", md: "flex-start" }}
                    >
                        <Stack spacing={1} sx={{ flexGrow: 1, minWidth: 0 }}>
                            <Stack direction="row" spacing={2} flexWrap="wrap" alignItems="center">
                                <Chip
                                    label={isSeller ? t("publink.sellerViewLabel") : t("publink.buyerViewLabel")}
                                    color={isSeller ? "primary" : "default"}
                                    variant="outlined"
                                    size="small"
                                    onClick={() => { }}
                                    clickable={false}
                                />
                                {saleSpace.envState && (
                                    <Chip
                                        label={saleSpace.envState === "ACTIVE" ? t("common.active") : t("common.inactive")}
                                        color={saleSpace.envState === "ACTIVE" ? "success" : "default"}
                                        size="small"
                                        onClick={() => { }}
                                        clickable={false}
                                    />
                                )}
                                {saleSpace.plannedEndedAt && (
                                    <CountdownChip
                                        targetDate={saleSpace.plannedEndedAt}
                                        {...(canEditWindow
                                            ? {
                                                onClick: () => openWindowEditor(),
                                                title: t("publink.editTimeHint"),
                                            }
                                            : {})}
                                    />
                                )}
                            </Stack>
                            <Stack spacing={0.5}>
                                {saleSpace.createdAt && (
                                    <Typography variant="caption" color="text.secondary">
                                        {t("publink.created")} {saleSpace.createdAt}
                                    </Typography>
                                )}
                                {saleSpace.endedAt && (
                                    <Typography variant="caption" color="text.secondary">
                                        {t("publink.willEnded")} {saleSpace.endedAt}
                                    </Typography>
                                )}
                                {saleSpace.plannedStartedAt && (
                                    <Typography variant="caption" color="text.secondary">
                                        {t("publink.plannedStartedAt")} {saleSpace.plannedStartedAt}
                                    </Typography>
                                )}
                                {saleSpace.plannedEndedAt && (
                                    <Typography
                                        variant="caption"
                                        color={canEditWindow ? "text.primary" : "text.secondary"}
                                        title={canEditWindow ? t("publink.editTimeHint") : undefined}
                                        onClick={canEditWindow ? () => openWindowEditor() : undefined}
                                        sx={canEditWindow
                                            ? {
                                                cursor: "pointer",
                                                textDecoration: "underline dotted",
                                                textUnderlineOffset: 3,
                                            }
                                            : undefined}
                                    >
                                        {t("publink.plannedEndedAt")} {saleSpace.plannedEndedAt}
                                    </Typography>
                                )}
                            </Stack>
                            {isScheduled && (
                                <Alert severity="warning">
                                    {t("publink.notStartedYet", { start: saleSpace.plannedStartedAt })}
                                </Alert>
                            )}
                            {windowNotice && (
                                <Alert
                                    severity="success"
                                    onClose={() => setWindowNotice("")}
                                >
                                    {windowNotice}
                                </Alert>
                            )}
                            {titleNotice && (
                                <Alert
                                    severity="success"
                                    onClose={() => setTitleNotice("")}
                                >
                                    {titleNotice}
                                </Alert>
                            )}
                        </Stack>
                        {firstProductPic && (
                            <Box
                                sx={{
                                    position: "relative",
                                    width: { xs: "100%", md: 360 },
                                    height: { xs: 220, md: "auto" },
                                    flexShrink: 0,
                                    minHeight: 0,
                                    // Stretch to whatever height the row already
                                    // has: the absolutely positioned image adds
                                    // none, so the header card never grows.
                                    alignSelf: { md: "stretch" },
                                }}
                            >
                                <Box
                                    component="img"
                                    src={firstProductPic.data || firstProductPic.link}
                                    alt={saleSpace.listProduct[0].productName || "product"}
                                    sx={{
                                        position: "absolute",
                                        inset: 0,
                                        width: "100%",
                                        height: "100%",
                                        objectFit: "cover",
                                        borderRadius: 2,
                                        display: "block",
                                    }}
                                />
                            </Box>
                        )}
                        <Box
                            sx={{
                                width: { xs: "100%", md: 360 },
                                flexShrink: 0,
                                // Bottom-right of the header: the left column
                                // keeps its top alignment, only this slot drops.
                                alignSelf: { md: "flex-end" },
                            }}
                        >
                            <EnvironmentTransferCard
                                transferInfo={saleSpace.transferInfo}
                                canManage={canManageTransfer}
                                mode={isSeller ? "seller" : "admin"}
                                requestUuid={saleSpace.reqUuid}
                                onChanged={refreshSaleSpace}
                                compact
                            />
                        </Box>
                    </Stack>
                </SectionBlock>

                {/* Yoga booking: the single weekly calendar screen replaces the
                    product cards and the order form for this link type. */}
                {canEditTitle && (isYoga || isBadminton) && saleSpace.listProduct?.length > 0 && (
                    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                        <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: "nowrap" }}>
                            {t("publink.productName")}:
                        </Typography>
                        <ProductTitleEditor
                            productId={saleSpace.listProduct[0].productId}
                            productName={saleSpace.listProduct[0].productName}
                            onSave={handleSaveProductTitle}
                            onSaved={handleProductTitleSaved}
                            titleSx={{ fontWeight: 700 }}
                        />
                    </Stack>
                )}
                {isYoga && (
                    <YogaSection
                        token={token}
                        saleEndedAt={saleSpace.plannedEndedAt}
                        onCopyWeekToNextWeek={canEditWindow ? handleCopyWeekToNextWeek : undefined}
                        focusWeekStart={yogaFocusWeekStart}
                    />
                )}
                {isBadminton && (
                    <BadmintonSection token={token} transferInfo={saleSpace.transferInfo} />
                )}

                {/* Products */}
                {!isYoga && !isBadminton && saleSpace.listProduct && saleSpace.listProduct.length > 0 && (
                    <SectionBlock
                        title={t("publink.products")}
                        description={
                            isSeller
                                ? t("publink.productsSellerDesc")
                                : t("publink.productsBuyerDesc")
                        }
                    >
                        <Grid container spacing={2}>
                            {saleSpace.listProduct.map((product, idx) => (
                                <Grid size={{ xs: 12, sm: 6, md: 4 }} key={idx}>
                                    <Card
                                        variant="outlined"
                                        sx={{
                                            height: "100%",
                                            display: "flex",
                                            flexDirection: "column",
                                        }}
                                    >
                                        <CardContent sx={{ flexGrow: 1 }}>
                                            {product.listPicProMap && product.listPicProMap.length > 0 && (
                                                <Stack direction="row" spacing={1} sx={{ mb: 1, flexWrap: "wrap" }}>
                                                    {product.listPicProMap.map((pic, i) => (
                                                        <Box
                                                            key={i}
                                                            component="img"
                                                            src={pic.data || pic.link}
                                                            alt={pic.title || ""}
                                                            sx={{
                                                                width: 60,
                                                                height: 60,
                                                                objectFit: "cover",
                                                                borderRadius: 1,
                                                                border: "1px solid",
                                                                borderColor: "divider",
                                                            }}
                                                        />
                                                    ))}
                                                </Stack>
                                            )}
                                            {/* The closing time sits with the images and is
                                                the entry point of the window editor. */}
                                            {canEditWindow && saleSpace.plannedEndedAt && (
                                                <Stack direction="row" sx={{ mb: 1 }}>
                                                    <CountdownChip
                                                        targetDate={saleSpace.plannedEndedAt}
                                                        onClick={() => openWindowEditor()}
                                                        title={t("publink.editTimeHint")}
                                                    />
                                                </Stack>
                                            )}
                                            {canEditTitle ? (
                                                <ProductTitleEditor
                                                    productId={product.productId}
                                                    productName={
                                                        product.productName || `${t("publink.products")} ${idx + 1}`
                                                    }
                                                    onSave={handleSaveProductTitle}
                                                    onSaved={handleProductTitleSaved}
                                                    titleSx={{ fontWeight: 700 }}
                                                    titleVariant="subtitle1"
                                                />
                                            ) : (
                                                <Typography variant="subtitle1" fontWeight="bold">
                                                    {product.productName || `${t("publink.products")} ${idx + 1}`}
                                                </Typography>
                                            )}
                                            <Stack spacing={0.5} sx={{ mt: 1 }}>
                                                {product.price != null && (
                                                    <Typography variant="body2" color="text.secondary">
                                                        {t("publink.price")} {product.price.toLocaleString()}{" "}
                                                        {product.unit || "VND"}
                                                    </Typography>
                                                )}
                                                {product.total_amount > 0 && (
                                                    <Typography variant="body2" color="text.secondary">
                                                        {t("publink.totalAmount")} {product.total_amount}
                                                    </Typography>
                                                )}
                                                {product.total_amount > 0 && (
                                                    <Typography variant="body2" color="text.secondary">
                                                        {t("publink.availableAmount")} {saleSpace.availableAmount}
                                                    </Typography>
                                                )}
                                            </Stack>
                                        </CardContent>
                                        {isSeller && (
                                            <Box sx={{ px: 2, pb: 1.5 }}>
                                                <Button
                                                    size="small"
                                                    variant="outlined"
                                                    fullWidth
                                                    onClick={() => handleOpenEdit(product)}
                                                    sx={{ borderRadius: 2 }}
                                                >
                                                    {t("publink.editProduct")}
                                                </Button>
                                            </Box>
                                        )}
                                    </Card>
                                </Grid>
                            ))}
                        </Grid>
                    </SectionBlock>
                )}

                {/* Seller/Admin: Orders Table */}
                {!isYoga && !isBadminton && canManageOrders && saleSpace.listOrder && saleSpace.listOrder.length > 0 && (
                    <SectionBlock
                        title={t("publink.orders")}
                        description={t("publink.ordersDesc")}
                    >
                        <OrdersManageTable
                            orders={saleSpace.listOrder}
                            token={token}
                            onRefresh={refreshSaleSpace}
                        />
                    </SectionBlock>
                )}

                {/* Seller/Admin: No orders yet */}
                {!isYoga && canManageOrders && (!saleSpace.listOrder || saleSpace.listOrder.length === 0) && (
                    <CardWrapper>
                        <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ textAlign: "center", py: 2 }}
                        >
                            {t("publink.noOrders")}
                        </Typography>
                    </CardWrapper>
                )}

                {/* Buyer: Order Form */}

                {!isYoga && isEnvStateActive && !isScheduled && <SectionBlock
                    title={t("publink.placeOrder")}
                    description={t("publink.placeOrderDesc")}
                >
                    {orderSuccess && <Alert severity="success">{orderSuccess}</Alert>}
                    <Box component="form" onSubmit={handlePlaceOrder}>
                        <Stack spacing={2}>
                            <TextField
                                label={t("publink.yourName")}
                                type="text"
                                value={buyerName}
                                onChange={(e) => setBuyerName(e.target.value)}
                                required
                                fullWidth
                                autoComplete="name"
                                autoCapitalize="words"
                                inputProps={{ enterKeyHint: "next" }}
                            />
                            <TextField
                                label={t("publink.amount")}
                                type="number"
                                value={orderAmount}
                                onChange={(e) => setOrderAmount(parseInt(e.target.value, 10) || 1)}
                                inputProps={{ min: 1, inputMode: "numeric", enterKeyHint: "done" }}
                                fullWidth
                            />
                            <TextField
                                label={t("publink.noteOptional")}
                                type="text"
                                value={orderNote}
                                onChange={(e) => setOrderNote(e.target.value)}
                                multiline
                                rows={2}
                                fullWidth
                            />
                            <Button
                                type="submit"
                                variant="contained"
                                size="large"
                                disabled={submitting || !buyerName}
                                // Full width on a phone: the thumb reaches it
                                // wherever it rests, and it is the whole point
                                // of the form.
                                sx={{ alignSelf: { xs: "stretch", sm: "flex-start" } }}
                            >
                                {submitting ? t("publink.placingOrder") : t("publink.placeOrderButton")}
                            </Button>
                        </Stack>
                    </Box>
                </SectionBlock>
                }

                {/* Discussion: one comment thread on the primary product, shown
                    at the end of the page for every product type (standard order,
                    yoga booking, badminton court). Reads are public (anonymous
                    buyers see it); posting/editing needs a signed-in account.
                    targetType/product id are generic, so the same component drops
                    onto post/guideline pages later with no change here. */}
                {saleSpace.listProduct && saleSpace.listProduct.length > 0 && (
                    <SectionBlock
                        title={t("comment.title")}
                        description={t("comment.sectionDesc")}
                    >
                        <CommentSection
                            targetType="PRODUCT"
                            targetId={String(saleSpace.listProduct[0].productId)}
                            showTitle={false}
                        />
                    </SectionBlock>
                )}
            </Stack>

            {/* Product edit: shared dialog; the page only tracks which product
                is open and refreshes once a save lands. */}
            <ProductEditDialog
                product={editProduct}
                token={token}
                onClose={() => setEditProduct(null)}
                onSaved={async (productId) => {
                    const refreshed = await refreshSaleSpace();
                    return refreshed?.listProduct?.find((p) => p.productId === productId);
                }}
            />

            {/* Sale window edit: opened by clicking any displayed closing time,
                or by the yoga "copy this week to next week" action. An admin
                edits through the admin route: the caller's own plan coverage
                says nothing about the seller's, and the server caps the
                extension against the owner's plan either way. */}
            <SaleWindowEditDialog
                open={windowOpen}
                adminMode={isAdmin}
                environment={buildWindowEnvironment()}
                suggestedEndValue={windowCopyWeek?.endAt}
                copyWeek={windowCopyWeek}
                onClose={closeWindowEditor}
                onSaved={handleWindowSaved}
            />
        </PageContainer>
    );
};

export default PublinkPage;
