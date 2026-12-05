import React, { useEffect, useState } from "react";
import {
    Alert,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Stack,
    TextField,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import { pubApi } from "../api/index";
import { buildProductMediaPayload } from "../api/productMediaApi";
import useDelayedClose from "../hooks/useDelayedClose";
import ProductMediaEditor from "./ProductMediaEditor";

/**
 * Seller product editor (name, price, stock, unit, pictures) shared by the
 * sale page and the admin environment detail page. Authorization lives on the
 * server: the endpoint validates the link token, so whoever can open the page
 * in a managing role can save through it.
 *
 * `requestUuid` is the environment the new picture files are uploaded against:
 * the server only lets a product adopt a file that was uploaded for its own
 * request, so the dialog needs it to send a reference instead of base64.
 */
const ProductEditDialog = ({ product, token, requestUuid, onClose, onSaved }) => {
    const { t } = useTranslation();
    const open = Boolean(product);
    const [editForm, setEditForm] = useState({});
    const [media, setMedia] = useState([]);
    const [saveError, setSaveError] = useState("");
    const [saveSuccess, setSaveSuccess] = useState("");
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!product) return;
        setEditForm({
            productId: product.productId,
            productName: product.productName || "",
            description: product.description || "",
            price: product.price ?? 0,
            amount: product.amount ?? 0,
            totalAmount: product.total_amount ?? 0,
            unit: product.unit || "VND",
        });
        setMedia((product.listPicProMap || []).map((pic) => ({
            ...pic,
            mediaType: pic.mediaType || "IMAGE",
        })));
        setSaveError("");
        setSaveSuccess("");
    }, [product]);

    const handleClose = () => {
        // A pending success close must not fire into a dialog the caller
        // already dismissed or reopened by hand.
        cancelClose();
        setEditForm({});
        setMedia([]);
        setSaveError("");
        setSaveSuccess("");
        onClose?.();
    };

    // The success alert lives inside this dialog, so dismissing it is the one
    // last step the caller should not have to take separately: keep the alert
    // on screen briefly, then close (see hooks/useDelayedClose).
    const { schedule: scheduleClose, cancel: cancelClose } =
        useDelayedClose(handleClose);

    const handleEditField = (field) => (e) => {
        const val = e.target.value;
        setEditForm((prev) => ({
            ...prev,
            [field]: ["price"].includes(field) ? parseFloat(val) || 0 :
                ["amount", "totalAmount"].includes(field) ? parseInt(val, 10) || 0 : val,
        }));
    };

    const handleSave = async () => {
        if (!editForm.productName || !editForm.productName.trim()) {
            setSaveError(t("publink.errors.productNameRequired"));
            return;
        }
        setSaving(true);
        setSaveError("");
        setSaveSuccess("");

        try {
            const payload = {
                token,
                productId: editForm.productId,
                productName: editForm.productName,
                description: editForm.description,
                price: editForm.price,
                amount: editForm.amount,
                totalAmount: editForm.totalAmount,
                unit: editForm.unit,
            };

            const originalPics = product.listPicProMap || [];
            const mediaChanged = media.length !== originalPics.length || media.some((item, index) => {
                const original = originalPics[index];
                return !original || Boolean(item.file)
                    || item.attachmentId !== original.attachmentId
                    || item.data !== original.data
                    || item.mediaType !== (original.mediaType || "IMAGE");
            });
            if (mediaChanged) {
                // A picture the page read from disk goes back as the same
                // reference, so saving the product again costs nothing but the
                // uuid; only a newly picked file is uploaded here.
                payload.listPicProMap = await buildProductMediaPayload(
                    media.map((item) => ({
                        ...item,
                        title: item.title
                            || (item.mediaType === "VIDEO" ? "product-video" : "product-image"),
                    })),
                    requestUuid,
                    { includeTitle: true },
                );
            }

            await pubApi.post("/api/v1/seller/product/update", payload);
            setSaveSuccess(t("publink.success.productUpdated"));
            const refreshed = await onSaved?.(editForm.productId);
            if (refreshed) {
                setMedia((refreshed.listPicProMap || []).map((pic) => ({
                    ...pic,
                    mediaType: pic.mediaType || "IMAGE",
                })));
            }
            scheduleClose();
        } catch (err) {
            console.error("Update product failed:", err);
            const errData = err?.response?.data;
            setSaveError(
                (typeof errData === "string" && errData) ||
                errData?.errorMessage ||
                errData?.message ||
                t("publink.errors.updateFailed")
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog
            open={open}
            onClose={handleClose}
            maxWidth="sm"
            fullWidth
        >
            <DialogTitle sx={{ pb: 1 }}>
                {t("publink.editProductTitle")}
            </DialogTitle>
            <DialogContent dividers>
                <Stack spacing={2.5} sx={{ pt: 1 }}>
                    {saveError && <Alert severity="error">{saveError}</Alert>}
                    {saveSuccess && <Alert severity="success">{saveSuccess}</Alert>}
                    <TextField
                        label={t("publink.productName")}
                        value={editForm.productName || ""}
                        onChange={handleEditField("productName")}
                        autoComplete="off"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        slotProps={{ htmlInput: { enterKeyHint: "next" } }}
                        required
                        fullWidth
                    />
                    <TextField
                        label={t("productForm.description")}
                        value={editForm.description || ""}
                        onChange={handleEditField("description")}
                        multiline
                        rows={4}
                        slotProps={{ htmlInput: { enterKeyHint: "next" } }}
                        fullWidth
                    />
                    <TextField
                        label={t("publink.price")}
                        type="number"
                        value={editForm.price ?? 0}
                        onChange={handleEditField("price")}
                        inputProps={{ min: 0, step: "any", inputMode: "decimal", enterKeyHint: "next" }}
                        fullWidth
                    />
                    <TextField
                        label={t("publink.unit")}
                        value={editForm.unit || ""}
                        onChange={handleEditField("unit")}
                        placeholder={t("publink.unitPlaceholder")}
                        autoComplete="off"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        slotProps={{ htmlInput: { enterKeyHint: "next" } }}
                        fullWidth
                    />
                    <TextField
                        label={t("publink.totalAvailable")}
                        type="number"
                        value={editForm.totalAmount ?? 0}
                        onChange={handleEditField("totalAmount")}
                        inputProps={{ min: 0, inputMode: "numeric", enterKeyHint: "done" }}
                        fullWidth
                    />

                    <ProductMediaEditor value={media} onChange={setMedia} />
                </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 2 }}>
                <Button onClick={handleClose} disabled={saving}>
                    {t("common.cancel")}
                </Button>
                <Button
                    onClick={handleSave}
                    variant="contained"
                    disabled={saving}
                >
                    {saving ? t("publink.saving") : t("publink.saveChanges")}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default ProductEditDialog;
