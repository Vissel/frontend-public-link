import React, { useState } from "react";
import {
    Alert,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from "@mui/material";
import { SvgIcon } from "@mui/material";
import { useTranslation } from "react-i18next";

const MAX_TITLE_LENGTH = 250;

const EditIcon = () => (
    <SvgIcon viewBox="0 0 24 24" sx={{ width: 16, height: 16 }}>
        <path
            d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
        />
    </SvgIcon>
);

/**
 * Inline product-title editor shared by the seller and admin environment lists
 * and the seller view of the product page. Only the title is submitted; the
 * parent owns the API call and row-state update.
 */
const ProductTitleEditor = ({ productId, productName, onSave, onSaved, titleSx, titleVariant = "body2", disabled = false }) => {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    const startEdit = (event) => {
        event.stopPropagation();
        setDraft(productName || "");
        setError("");
        setOpen(true);
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        event.stopPropagation();
        const title = draft.trim();
        if (!title) {
            setError(t("productTitle.errors.required"));
            return;
        }
        if (title.length > MAX_TITLE_LENGTH) {
            setError(t("productTitle.errors.tooLong"));
            return;
        }

        setSaving(true);
        setError("");
        try {
            const savedName = await onSave(productId, title);
            onSaved?.(savedName || title);
            setOpen(false);
        } catch (err) {
            console.error("Failed to update product title", err);
            setError(t("productTitle.errors.saveFailed"));
        } finally {
            setSaving(false);
        }
    };

    if (productId == null || disabled) {
        return (
            <Typography variant={titleVariant} noWrap title={productName || ""} sx={{ minWidth: 0, ...titleSx }}>
                {productName || "\u2014"}
            </Typography>
        );
    }

    return (
        <>
            <Stack
                direction="row"
                spacing={0.5}
                alignItems="center"
                sx={{ minWidth: 0 }}
                onClick={(event) => event.stopPropagation()}
            >
                <Typography
                    variant={titleVariant}
                    noWrap
                    title={productName || ""}
                    sx={{ minWidth: 0, ...titleSx }}
                >
                    {productName || "\u2014"}
                </Typography>
                <Tooltip title={t("productTitle.edit")} disableTouchListener>
                    <IconButton
                        size="small"
                        color="primary"
                        aria-label={t("productTitle.edit")}
                        onClick={startEdit}
                        sx={{ flexShrink: 0 }}
                    >
                        <EditIcon />
                    </IconButton>
                </Tooltip>
            </Stack>

            <Dialog
                open={open}
                onClose={saving ? undefined : () => setOpen(false)}
                maxWidth="xs"
                fullWidth
                onClick={(event) => event.stopPropagation()}
            >
                <form onSubmit={handleSubmit}>
                    <DialogTitle>{t("productTitle.dialogTitle")}</DialogTitle>
                    <DialogContent>
                        <Stack spacing={2} sx={{ pt: 1 }}>
                            {error && <Alert severity="error">{error}</Alert>}
                            <TextField
                                label={t("productTitle.label")}
                                value={draft}
                                onChange={(event) => setDraft(event.target.value)}
                                autoFocus
                                required
                                fullWidth
                                autoComplete="off"
                                autoCapitalize="sentences"
                                spellCheck
                                slotProps={{ htmlInput: { maxLength: MAX_TITLE_LENGTH, enterKeyHint: "done" } }}
                            />
                        </Stack>
                    </DialogContent>
                    <DialogActions>
                        <Button type="button" onClick={() => setOpen(false)} disabled={saving}>
                            {t("common.cancel")}
                        </Button>
                        <Button
                            type="submit"
                            variant="contained"
                            disabled={saving || !draft.trim() || draft.trim().length > MAX_TITLE_LENGTH}
                        >
                            {saving ? t("common.saving") : t("common.save")}
                        </Button>
                    </DialogActions>
                </form>
            </Dialog>
        </>
    );
};

export default ProductTitleEditor;
