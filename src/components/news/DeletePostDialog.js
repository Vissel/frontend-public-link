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
    Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import useDelayedClose from "../../hooks/useDelayedClose";
import { adminDeletePost, deletePost } from "../../api/newsApi";
import { isStaleNewsError, newsErrorMessage } from "../../util/newsErrors";

const MAX_REASON_CHARS = 500;

/**
 * The confirm step of a soft delete, with the reason as a real field.
 *
 * The reason is not decoration: it is the only thing the post's direct link will
 * show afterwards, so the dialog prefills the default wording and lets the
 * author or administrator replace it. The version the caller saw travels with
 * the delete, which makes a double click idempotent and a stale tab a 409
 * instead of a silent overwrite.
 */
const DeletePostDialog = ({ open, onClose, post, admin = false, onDeleted, onStale }) => {
    const { t } = useTranslation();
    const { schedule, cancel } = useDelayedClose(onClose);

    const [reason, setReason] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [done, setDone] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        if (!open) return;
        cancel();
        setReason(t("news.deleteReason.default"));
        setSubmitting(false);
        setDone(false);
        setError("");
    }, [open, post?.uuid, cancel, t]);

    const submit = async () => {
        if (!post) return;
        setSubmitting(true);
        setError("");
        try {
            const payload = {
                reason: reason.trim() || t("news.deleteReason.default"),
                expectedVersion: post.version,
            };
            const { data } = admin
                ? await adminDeletePost(post.uuid, { ...payload, reasonCode: "ADMIN_REMOVED" })
                : await deletePost(post.uuid, payload);
            setDone(true);
            if (onDeleted) onDeleted(data || null);
            schedule();
        } catch (e) {
            if (isStaleNewsError(e) && onStale) {
                onStale();
                return;
            }
            setError(newsErrorMessage(e, t));
        } finally {
            setSubmitting(false);
        }
    };

    const closeDialog = () => {
        cancel();
        onClose();
    };

    return (
        <Dialog
            open={open}
            onClose={closeDialog}
            maxWidth="sm"
            fullWidth
            PaperProps={{ sx: { borderRadius: 3 } }}
        >
            <DialogTitle>
                {admin ? t("news.deleteReason.adminTitle") : t("news.deleteReason.title")}
            </DialogTitle>
            <DialogContent>
                <Stack spacing={2} sx={{ pt: 0.5 }}>
                    {error ? (
                        <Alert severity="error" onClose={() => setError("")}>
                            {error}
                        </Alert>
                    ) : null}

                    <Typography variant="body2" color="text.secondary">
                        {t("news.deleteReason.body")}
                    </Typography>

                    {post?.title ? (
                        <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                            {post.title}
                        </Typography>
                    ) : null}

                    <TextField
                        label={t("news.deleteReason.label")}
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        multiline
                        minRows={3}
                        inputProps={{ maxLength: MAX_REASON_CHARS }}
                        helperText={t("news.deleteReason.hint", { max: MAX_REASON_CHARS })}
                        autoComplete="off"
                        enterKeyHint="done"
                        disabled={submitting || done}
                    />

                    {done ? <Alert severity="success">{t("news.deleteReason.saved")}</Alert> : null}
                </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={closeDialog} disabled={submitting}>
                    {t("common.cancel")}
                </Button>
                <Button color="error" variant="contained" onClick={submit} disabled={submitting || done}>
                    {t("news.deleteReason.submit")}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default DeletePostDialog;
