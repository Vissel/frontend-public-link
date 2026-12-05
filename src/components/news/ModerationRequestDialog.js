import React, { useEffect, useRef, useState } from "react";
import {
    Alert,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    MenuItem,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import { DateTimePicker } from "@mui/x-date-pickers/DateTimePicker";
import dayjs from "dayjs";
import { useTranslation } from "react-i18next";
import useDelayedClose from "../../hooks/useDelayedClose";
import { requestModeration } from "../../api/newsApi";
import { isStaleNewsError, newsErrorMessage } from "../../util/newsErrors";

const MAX_REASON_CHARS = 500;
const DEFAULT_WINDOW_HOURS = 24;

const newIdempotencyKey = () =>
    window.crypto?.randomUUID
        ? window.crypto.randomUUID()
        : `mod-${Date.now()}-${Math.random().toString(16).slice(2)}`;

/**
 * An administrator asking the poster to edit or delete before a deadline.
 *
 * The deadline is explicit — there is no "default in 24 hours" on the server —
 * because a post disappearing on its own must never be a surprise. The picker
 * shows DD/MM/YYYY HH:mm through the app-wide PickerProvider and the dialog
 * converts that local time to an ISO instant, which is what the backend stores.
 *
 * The idempotency key is generated once per opening: a retried submit after a
 * flaky network returns the original request instead of failing with "already
 * pending", while a genuinely different ask gets a fresh key.
 */
const ModerationRequestDialog = ({ open, onClose, post, onCreated, onStale }) => {
    const { t } = useTranslation();
    const { schedule, cancel } = useDelayedClose(onClose);
    const keyRef = useRef("");

    const [action, setAction] = useState("EDIT");
    const [reason, setReason] = useState("");
    const [deadline, setDeadline] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [done, setDone] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        if (!open) return;
        cancel();
        keyRef.current = newIdempotencyKey();
        setAction("EDIT");
        setReason("");
        setDeadline(dayjs().add(DEFAULT_WINDOW_HOURS, "hour").format("YYYY-MM-DDTHH:mm"));
        setSubmitting(false);
        setDone(false);
        setError("");
    }, [open, post?.uuid, cancel]);

    const submit = async () => {
        if (!post) return;
        const trimmed = reason.trim();
        if (!trimmed) {
            setError(t("news.moderation.reasonRequired"));
            return;
        }
        const deadlineDay = dayjs(deadline);
        if (!deadlineDay.isValid() || !deadlineDay.isAfter(dayjs())) {
            setError(t("news.errors.deadline"));
            return;
        }
        setSubmitting(true);
        setError("");
        try {
            const { data } = await requestModeration(post.uuid, {
                action,
                reason: trimmed,
                deadlineAt: deadlineDay.toDate().toISOString(),
                expectedVersion: post.version,
                idempotencyKey: keyRef.current,
            });
            setDone(true);
            if (onCreated) onCreated(data || null);
            schedule();
        } catch (e) {
            if (isStaleNewsError(e) && onStale) {
                onStale();
                return;
            }
            setError(newsErrorMessage(e, t, "news.errors.moderation"));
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
            <DialogTitle>{t("news.moderation.title")}</DialogTitle>
            <DialogContent>
                <Stack spacing={2} sx={{ pt: 0.5 }}>
                    {error ? (
                        <Alert severity="error" onClose={() => setError("")}>
                            {error}
                        </Alert>
                    ) : null}

                    <Typography variant="body2" color="text.secondary">
                        {t("news.moderation.body", {
                            poster: post?.authorUsername || "\u2014",
                        })}
                    </Typography>

                    {post?.title ? (
                        <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                            {post.title}
                        </Typography>
                    ) : null}

                    <TextField
                        select
                        label={t("news.moderation.actionLabel")}
                        value={action}
                        onChange={(event) => setAction(event.target.value)}
                        disabled={submitting || done}
                    >
                        <MenuItem value="EDIT">{t("news.moderation.actionEdit")}</MenuItem>
                        <MenuItem value="DELETE">{t("news.moderation.actionDelete")}</MenuItem>
                    </TextField>

                    <TextField
                        label={t("news.moderation.reason")}
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        multiline
                        minRows={3}
                        inputProps={{ maxLength: MAX_REASON_CHARS }}
                        helperText={t("news.moderation.reasonHint")}
                        autoComplete="off"
                        enterKeyHint="next"
                        disabled={submitting || done}
                    />

                    <DateTimePicker
                        label={t("news.moderation.deadline")}
                        ampm={false}
                        value={deadline ? dayjs(deadline) : null}
                        onChange={(value) =>
                            setDeadline(value ? value.format("YYYY-MM-DDTHH:mm") : "")
                        }
                        minDateTime={dayjs()}
                        slotProps={{ textField: { fullWidth: true, size: "small" } }}
                        disabled={submitting || done}
                    />
                    <Typography variant="caption" color="text.secondary">
                        {t("news.moderation.deadlineHint")}
                    </Typography>

                    {done ? <Alert severity="success">{t("news.moderation.sent")}</Alert> : null}
                </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={closeDialog} disabled={submitting}>
                    {t("common.cancel")}
                </Button>
                <Button variant="contained" onClick={submit} disabled={submitting || done}>
                    {t("news.moderation.submit")}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default ModerationRequestDialog;
