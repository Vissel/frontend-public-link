import React, { useEffect, useRef, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Grid,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import { pubApi } from "../api/index";
import useDelayedClose from "../hooks/useDelayedClose";

const MAX_IMAGES = 6;
const MAX_FILE_SIZE_BYTES = 1 * 1024 * 1024; // 1 MB (base64 adds ~33% overhead)
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

const readFileAsBase64 = (file) => {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error(`Failed to read: ${file.name}`));
        reader.readAsDataURL(file);
    });
};

/**
 * Seller product editor (name, price, stock, unit, pictures) shared by the
 * sale page and the admin environment detail page. Authorization lives on the
 * server: the endpoint validates the link token, so whoever can open the page
 * in a managing role can save through it.
 */
const ProductEditDialog = ({ product, token, onClose, onSaved }) => {
    const { t } = useTranslation();
    const open = Boolean(product);
    const [editForm, setEditForm] = useState({});
    const [existingPics, setExistingPics] = useState([]);
    const [newImageFiles, setNewImageFiles] = useState([]);
    const [newImagePreviews, setNewImagePreviews] = useState([]);
    const [imageError, setImageError] = useState("");
    const [saveError, setSaveError] = useState("");
    const [saveSuccess, setSaveSuccess] = useState("");
    const [saving, setSaving] = useState(false);
    const fileInputRef = useRef(null);

    useEffect(() => {
        if (!product) return;
        setEditForm({
            productId: product.productId,
            productName: product.productName || "",
            price: product.price ?? 0,
            amount: product.amount ?? 0,
            total_amount: product.total_amount ?? 0,
            unit: product.unit || "VND",
        });
        setExistingPics(product.listPicProMap || []);
        setNewImageFiles([]);
        setNewImagePreviews([]);
        setImageError("");
        setSaveError("");
        setSaveSuccess("");
    }, [product]);

    const handleClose = () => {
        // A pending success close must not fire into a dialog the caller
        // already dismissed or reopened by hand.
        cancelClose();
        setEditForm({});
        setExistingPics([]);
        // Revoke object URLs to avoid memory leaks
        newImagePreviews.forEach((url) => URL.revokeObjectURL(url));
        setNewImageFiles([]);
        setNewImagePreviews([]);
        setImageError("");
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
                ["amount", "total_amount"].includes(field) ? parseInt(val, 10) || 0 : val,
        }));
    };

    const handleAddImages = (e) => {
        setImageError("");
        const files = Array.from(e.target.files);
        const totalImages = existingPics.length + newImageFiles.length;

        if (totalImages + files.length > MAX_IMAGES) {
            setImageError(`${t("publink.errors.maxImages")}`);
            return;
        }
        for (const file of files) {
            if (!ALLOWED_TYPES.includes(file.type)) {
                setImageError(t("publink.errors.fileType"));
                return;
            }
            if (file.size > MAX_FILE_SIZE_BYTES) {
                setImageError(t("publink.errors.fileSize"));
                return;
            }
        }

        const updated = [...newImageFiles, ...files].slice(0, MAX_IMAGES);
        setNewImageFiles(updated);
        // Create object URLs for previews
        const newUrls = files.map((f) => URL.createObjectURL(f));
        setNewImagePreviews((prev) => [...prev, ...newUrls].slice(0, MAX_IMAGES));
        e.target.value = "";
    };

    const handleRemoveExistingPic = (index) => {
        setExistingPics((prev) => prev.filter((_, i) => i !== index));
    };

    const handleRemoveNewImage = (index) => {
        URL.revokeObjectURL(newImagePreviews[index]);
        setNewImageFiles((prev) => prev.filter((_, i) => i !== index));
        setNewImagePreviews((prev) => prev.filter((_, i) => i !== index));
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
            // Detect if pictures have changed
            const originalPicsCount = (product.listPicProMap || []).length;
            const picsChanged = newImageFiles.length > 0 || existingPics.length !== originalPicsCount;

            // Build the request payload
            const payload = {
                token,
                productId: editForm.productId,
                productName: editForm.productName,
                price: editForm.price,
                amount: editForm.amount,
                totalAmount: editForm.total_amount,
                unit: editForm.unit,
            };

            // Only send listPicProMap if pictures have changed
            if (picsChanged) {
                // Convert new image files to base64 data URIs
                const newPicData = await Promise.all(
                    newImageFiles.map((file) => readFileAsBase64(file))
                );

                // Build listPicProMap: keep existing + append new
                payload.listPicProMap = [
                    ...existingPics.map((pic) => ({
                        data: pic.data || null,
                        link: pic.link || null,
                        title: pic.title || "product-image",
                    })),
                    ...newPicData.map((dataUri) => ({
                        data: dataUri,
                        link: null,
                        title: "product-image",
                    })),
                ];
            }

            await pubApi.post("/api/v1/seller/product/update", payload);
            setSaveSuccess(t("publink.success.productUpdated"));
            const refreshed = await onSaved?.(editForm.productId);
            if (refreshed) {
                setExistingPics(refreshed.listPicProMap || []);
            }
            // Clear new images after save
            newImagePreviews.forEach((url) => URL.revokeObjectURL(url));
            setNewImageFiles([]);
            setNewImagePreviews([]);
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
                        required
                        fullWidth
                    />
                    <TextField
                        label={t("publink.price")}
                        type="number"
                        value={editForm.price ?? 0}
                        onChange={handleEditField("price")}
                        inputProps={{ min: 0, step: "any" }}
                        fullWidth
                    />
                    <TextField
                        label={t("publink.unit")}
                        value={editForm.unit || ""}
                        onChange={handleEditField("unit")}
                        placeholder={t("publink.unitPlaceholder")}
                        fullWidth
                    />
                    <TextField
                        label={t("publink.totalAvailable")}
                        type="number"
                        value={editForm.amount ?? 0}
                        onChange={handleEditField("amount")}
                        inputProps={{ min: 0 }}
                        fullWidth
                    />

                    {/* Image management */}
                    <Stack spacing={1.5}>
                        <Typography variant="subtitle2">
                            {t("publink.images")} ({existingPics.length + newImageFiles.length}/{MAX_IMAGES})
                        </Typography>
                        <Typography variant="body2" color="text.secondary">
                            {t("publink.imagesNote")}
                        </Typography>

                        {imageError && (
                            <Typography variant="caption" color="error">
                                {imageError}
                            </Typography>
                        )}

                        {existingPics.length + newImageFiles.length < MAX_IMAGES && (
                            <Button component="label" variant="outlined" size="small" sx={{ alignSelf: "flex-start" }}>
                                {t("publink.addImages")}
                                <Box
                                    component="input"
                                    hidden
                                    type="file"
                                    multiple
                                    accept="image/jpeg,image/png,image/webp"
                                    ref={fileInputRef}
                                    onChange={handleAddImages}
                                />
                            </Button>
                        )}

                        {existingPics.length > 0 && (
                            <Grid container spacing={1}>
                                {existingPics.map((pic, i) => (
                                    <Grid key={`existing-${i}`} size={{ xs: 4, sm: 3 }}>
                                        <Box sx={{ position: "relative" }}>
                                            <Box
                                                component="img"
                                                src={pic.data || pic.link}
                                                alt={pic.title || `img-${i}`}
                                                sx={{
                                                    width: "100%",
                                                    aspectRatio: "1 / 1",
                                                    objectFit: "cover",
                                                    borderRadius: 1.5,
                                                    display: "block",
                                                    border: "1px solid",
                                                    borderColor: "divider",
                                                }}
                                            />
                                            <Button
                                                size="small"
                                                onClick={() => handleRemoveExistingPic(i)}
                                                sx={{
                                                    position: "absolute",
                                                    top: 2,
                                                    right: 2,
                                                    minWidth: 22,
                                                    width: 22,
                                                    height: 22,
                                                    p: 0,
                                                    fontSize: 12,
                                                    lineHeight: 1,
                                                    bgcolor: "rgba(255,255,255,0.85)",
                                                    color: "error.main",
                                                    "&:hover": { bgcolor: "rgba(255,255,255,0.95)" },
                                                }}
                                            >
                                                ✕
                                            </Button>
                                        </Box>
                                    </Grid>
                                ))}
                            </Grid>
                        )}

                        {newImagePreviews.length > 0 && (
                            <Grid container spacing={1}>
                                {newImagePreviews.map((previewUrl, i) => (
                                    <Grid key={`new-${i}`} size={{ xs: 4, sm: 3 }}>
                                        <Box sx={{ position: "relative" }}>
                                            <Box
                                                component="img"
                                                src={previewUrl}
                                                alt={`new-img-${i}`}
                                                sx={{
                                                    width: "100%",
                                                    aspectRatio: "1 / 1",
                                                    objectFit: "cover",
                                                    borderRadius: 1.5,
                                                    display: "block",
                                                    border: "2px solid",
                                                    borderColor: "primary.main",
                                                }}
                                            />
                                            <Button
                                                size="small"
                                                onClick={() => handleRemoveNewImage(i)}
                                                sx={{
                                                    position: "absolute",
                                                    top: 2,
                                                    right: 2,
                                                    minWidth: 22,
                                                    width: 22,
                                                    height: 22,
                                                    p: 0,
                                                    fontSize: 12,
                                                    lineHeight: 1,
                                                    bgcolor: "rgba(255,255,255,0.85)",
                                                    color: "error.main",
                                                    "&:hover": { bgcolor: "rgba(255,255,255,0.95)" },
                                                }}
                                            >
                                                ✕
                                            </Button>
                                        </Box>
                                    </Grid>
                                ))}
                            </Grid>
                        )}
                    </Stack>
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
