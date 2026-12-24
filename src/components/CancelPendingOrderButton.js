import React, { useState } from "react";
import {
    Alert,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Stack,
    Typography,
} from "@mui/material";
import { pubApi } from "../api";
import { useTranslation } from "react-i18next";

/**
 * Escape hatch for an order that is still waiting for payment.
 *
 * <p>
 * Until this existed, any open order - even one an admin never verified for
 * weeks - hid the whole catalogue and blocked every new purchase on the server,
 * leaving the account stuck forever. Cancelling marks the payment rejected and
 * the assignment inactive so the screen falls back to buying a plan.
 *
 * @param paymentCode  the payment the screen is showing, when known; sent so a
 *                     stale screen cannot cancel an order opened meanwhile
 * @param onCancelled  receives the fresh state (or null) after the cancel succeeds
 */
const CancelPendingOrderButton = ({ paymentCode = "", onCancelled, disabled = false }) => {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [working, setWorking] = useState(false);
    const [error, setError] = useState("");

    const handleOpen = () => {
        setError("");
        setOpen(true);
    };

    const handleClose = () => {
        if (!working) {
            setOpen(false);
        }
    };

    const handleCancel = async () => {
        setError("");
        setWorking(true);
        try {
            const payload = paymentCode ? { paymentCode } : {};
            const res = await pubApi.post("/api/v1/sellerPlan/cancelPending", payload);
            setOpen(false);
            if (onCancelled) {
                onCancelled(res.data || null);
            }
        } catch (err) {
            console.error("Failed to cancel the pending order", err);
            setError(err?.response?.data?.message || t("cancelPendingOrder.failed"));
        } finally {
            setWorking(false);
        }
    };

    return (
        <>
            <Button variant="outlined" color="error" onClick={handleOpen} disabled={disabled}>
                {t("cancelPendingOrder.button")}
            </Button>
            <Dialog open={open} onClose={handleClose} fullWidth maxWidth="xs">
                <DialogTitle>{t("cancelPendingOrder.title")}</DialogTitle>
                <DialogContent>
                    <Stack spacing={1.5} sx={{ pt: 0.5 }}>
                        {error && <Alert severity="error">{error}</Alert>}
                        <Typography variant="body2" color="text.secondary">
                            {t("cancelPendingOrder.body")}
                        </Typography>
                        <Typography variant="caption" color="warning.main">
                            {t("cancelPendingOrder.warning")}
                        </Typography>
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button onClick={handleClose} disabled={working}>
                        {t("common.cancel")}
                    </Button>
                    <Button onClick={handleCancel} color="error" variant="contained" disabled={working}>
                        {working ? t("cancelPendingOrder.cancelling") : t("cancelPendingOrder.confirm")}
                    </Button>
                </DialogActions>
            </Dialog>
        </>
    );
};

export default CancelPendingOrderButton;
