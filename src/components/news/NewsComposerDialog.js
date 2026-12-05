import React, { useEffect, useRef, useState } from "react";
import {
    Alert,
    Box,
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    IconButton,
    Stack,
    TextField,
    Typography,
    useMediaQuery,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import useDelayedClose from "../../hooks/useDelayedClose";
import { formatChatBytes } from "../../util/useChatAttachmentDraft";
import { isStaleNewsError, newsErrorMessage } from "../../util/newsErrors";
import {
    adminEditPost,
    createGuideline,
    createPost,
    editPost,
    newsFileUrl,
} from "../../api/newsApi";
import { CloseIcon, FileIcon, VideoIcon } from "./NewsIcons";

const MAX_MEDIA = 4;
const MAX_VIDEOS = 1;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
const ACCEPTED_FILES =
    "image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,application/pdf,text/plain,text/csv,.docx,.xlsx,.pptx";

const mediaOf = (post) => {
    if (Array.isArray(post.media)) {
        return post.media;
    }
    return (post.images || []).map((image) => ({ ...image, kind: "IMAGE" }));
};

const kindOf = (file) => {
    if (file.type.startsWith("image/")) return "IMAGE";
    if (file.type.startsWith("video/")) return "VIDEO";
    return "FILE";
};

/**
 * Create/edit dialog for news posts. One dialog serves four modes:
 *  - new NEWS post (any authoring role),
 *  - new GUIDELINE (admin switch, POST /api/v1/admin/posts),
 *  - edit of the poster's own post,
 *  - admin edit of somebody else's post (PUT /api/v1/admin/posts/{uuid}).
 *
 * Editing applies to MEDIA too: existing attachments can be removed (and their
 * order kept), and new images, videos or files appended. Untouched media is
 * never resent — a title-only save goes as JSON so the server keeps the
 * attachments exactly as they are.
 *
 * Client-side limits mirror the server's so the common mistake is caught before
 * a 64 MB upload; the server remains the authority.
 *
 * Follows the repo's submit-then-close standard: on success the dialog flashes a
 * confirmation and auto-closes via useDelayedClose; failures stay open with the
 * mapped server reason.
 */
const NewsComposerDialog = ({
    open,
    onClose,
    isAdmin = false,
    asAdmin = false,
    existing = null,
    onSaved,
    onStale,
}) => {
    const { t } = useTranslation();
    const fileInputRef = useRef(null);
    const { schedule, cancel } = useDelayedClose(onClose);
    // Full-bleed on a phone (the repo's dialog rule); a sheet on tablets up.
    const isSmall = useMediaQuery((theme) => theme.breakpoints.down("md"));

    const [title, setTitle] = useState("");
    const [body, setBody] = useState("");
    const [asGuideline, setAsGuideline] = useState(false);
    const [kept, setKept] = useState([]); // server media still attached
    const [picks, setPicks] = useState([]); // {file, kind, previewUrl, fileName, sizeBytes}
    const [submitting, setSubmitting] = useState(false);
    const [done, setDone] = useState(false);
    const [error, setError] = useState("");

    // Fresh fields every time the dialog opens (and on mode switches while
    // mounted, e.g. the detail page reusing it for edit).
    useEffect(() => {
        if (!open) return;
        cancel();
        setTitle(existing?.title || "");
        setBody(existing?.body || "");
        setAsGuideline(existing?.type === "GUIDELINE" || false);
        setKept(existing ? mediaOf(existing) : []);
        setPicks([]);
        setSubmitting(false);
        setDone(false);
        setError("");
    }, [open, existing, cancel]);

    const addFiles = (fileList) => {
        const incoming = Array.from(fileList || []);
        if (incoming.length === 0) return;

        const next = [...picks];
        let videos =
            kept.filter((item) => item.kind === "VIDEO").length +
            next.filter((item) => item.kind === "VIDEO").length;
        let bytes =
            kept.reduce((sum, item) => sum + (Number(item.sizeBytes) || 0), 0) +
            next.reduce((sum, item) => sum + item.sizeBytes, 0);
        let failure = "";

        for (const file of incoming) {
            const kind = kindOf(file);
            if (kept.length + next.length >= MAX_MEDIA) {
                failure = t("news.composer.mediaLimit", { max: MAX_MEDIA });
                break;
            }
            if (kind === "VIDEO" && videos >= MAX_VIDEOS) {
                failure = t("news.composer.videoLimit", { max: MAX_VIDEOS });
                continue;
            }
            if (bytes + file.size > MAX_TOTAL_BYTES) {
                failure = t("news.composer.totalLimit", { max: "64 MB" });
                break;
            }
            next.push({
                file,
                kind,
                previewUrl: kind === "IMAGE" ? URL.createObjectURL(file) : "",
                fileName: file.name,
                sizeBytes: file.size,
            });
            bytes += file.size;
            if (kind === "VIDEO") videos += 1;
        }

        setPicks(next);
        setError(failure);
    };

    const removeKept = (uuid) => {
        setKept((current) => current.filter((item) => item.uuid !== uuid));
    };

    const removePick = (index) => {
        setPicks((current) => {
            const target = current[index];
            if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
            return current.filter((_, position) => position !== index);
        });
    };

    const submit = async () => {
        const trimmedTitle = title.trim();
        if (!trimmedTitle) {
            setError(t("news.errors.title"));
            return;
        }
        setSubmitting(true);
        setError("");
        try {
            let saved;
            if (existing) {
                const original = mediaOf(existing);
                const files = picks.map((pick) => pick.file);
                const touchesMedia = original.length !== kept.length || files.length > 0;
                const payload = {
                    title: trimmedTitle,
                    body,
                    expectedVersion: existing.version,
                };
                if (touchesMedia) {
                    payload.retainedMediaUuids = kept.map((item) => item.uuid);
                    payload.files = files;
                }
                const { data } = asAdmin
                    ? await adminEditPost(existing.uuid, payload)
                    : await editPost(existing.uuid, payload);
                saved = data;
            } else {
                const form = new FormData();
                form.append("title", trimmedTitle);
                if (body.trim()) form.append("body", body);
                picks.forEach((pick) => form.append("files", pick.file));
                const { data } = asGuideline && isAdmin
                    ? await createGuideline(form)
                    : await createPost(form);
                saved = data;
            }
            picks.forEach((pick) => {
                if (pick.previewUrl) URL.revokeObjectURL(pick.previewUrl);
            });
            setDone(true);
            if (onSaved) onSaved(saved);
            schedule();
        } catch (e) {
            if (isStaleNewsError(e) && onStale) {
                cancel();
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
        picks.forEach((pick) => {
            if (pick.previewUrl) URL.revokeObjectURL(pick.previewUrl);
        });
        onClose();
    };

    const totalMedia = kept.length + picks.length;

    return (
        <Dialog
            open={open}
            onClose={closeDialog}
            maxWidth="sm"
            fullWidth
            fullScreen={isSmall}
            PaperProps={{ sx: { borderRadius: 3 } }}
        >
            <DialogTitle>{existing ? t("news.composer.editTitle") : t("news.composer.title")}</DialogTitle>
            <DialogContent>
                <Stack spacing={2} sx={{ pt: 0.5 }}>
                    {error ? (
                        <Alert severity="error" onClose={() => setError("")}>
                            {error}
                        </Alert>
                    ) : null}

                    <TextField
                        label={t("news.composer.postTitle")}
                        value={title}
                        onChange={(event) => setTitle(event.target.value)}
                        inputProps={{ maxLength: 300 }}
                        autoComplete="off"
                        autoCapitalize="sentences"
                        enterKeyHint="next"
                        disabled={submitting || done}
                    />

                    <TextField
                        label={t("news.composer.body")}
                        value={body}
                        onChange={(event) => setBody(event.target.value)}
                        multiline
                        minRows={5}
                        inputProps={{ maxLength: 10000 }}
                        autoComplete="off"
                        enterKeyHint="send"
                        disabled={submitting || done}
                    />

                    <Box>
                        <Button
                            variant="outlined"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={submitting || done || totalMedia >= MAX_MEDIA}
                        >
                            {t("news.composer.addMedia")}
                        </Button>
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept={ACCEPTED_FILES}
                            multiple
                            hidden
                            onChange={(event) => {
                                addFiles(event.target.files);
                                event.target.value = "";
                            }}
                        />
                        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.5 }}>
                            {t("news.composer.mediaHint", { max: MAX_MEDIA, videos: MAX_VIDEOS })}
                        </Typography>

                        {totalMedia > 0 ? (
                            <Stack spacing={1} sx={{ mt: 1.5 }}>
                                {[...kept, ...picks].map((item, index) => {
                                    const isExisting = Boolean(item.uuid);
                                    return (
                                        <Stack
                                            key={item.uuid || item.previewUrl || `media-${index}`}
                                            direction="row"
                                            spacing={1}
                                            alignItems="center"
                                            sx={{
                                                border: "1px solid",
                                                borderColor: "divider",
                                                borderRadius: 1.5,
                                                p: 0.75,
                                            }}
                                        >
                                            {item.kind === "IMAGE" ? (
                                                <Box
                                                    component="img"
                                                    src={isExisting ? newsFileUrl(item.url) : item.previewUrl}
                                                    alt=""
                                                    sx={{
                                                        width: 56,
                                                        height: 56,
                                                        objectFit: "cover",
                                                        borderRadius: 1,
                                                        flexShrink: 0,
                                                    }}
                                                />
                                            ) : (
                                                <Box
                                                    sx={{
                                                        width: 56,
                                                        height: 56,
                                                        display: "grid",
                                                        placeItems: "center",
                                                        bgcolor: "action.hover",
                                                        borderRadius: 1,
                                                        flexShrink: 0,
                                                    }}
                                                >
                                                    {item.kind === "VIDEO" ? <VideoIcon /> : <FileIcon />}
                                                </Box>
                                            )}
                                            <Box sx={{ minWidth: 0, flex: 1 }}>
                                                <Typography variant="body2" noWrap>
                                                    {item.fileName || t("news.mediaFile")}
                                                </Typography>
                                                <Typography variant="caption" color="text.secondary">
                                                    {item.kind === "IMAGE"
                                                        ? t("news.composer.kindImage")
                                                        : item.kind === "VIDEO"
                                                            ? t("news.composer.kindVideo")
                                                            : t("news.composer.kindFile")}
                                                    {item.sizeBytes ? ` · ${formatChatBytes(item.sizeBytes)}` : ""}
                                                </Typography>
                                            </Box>
                                            {!submitting && !done ? (
                                                <IconButton
                                                    size="small"
                                                    aria-label={t("news.composer.removeMedia")}
                                                    onClick={() =>
                                                        isExisting ? removeKept(item.uuid) : removePick(index - kept.length)
                                                    }
                                                >
                                                    <CloseIcon fontSize="small" />
                                                </IconButton>
                                            ) : null}
                                        </Stack>
                                    );
                                })}
                            </Stack>
                        ) : null}
                    </Box>

                    {!existing && isAdmin && (
                        <FormControlLabel
                            control={
                                <Checkbox
                                    checked={asGuideline}
                                    onChange={(event) => setAsGuideline(event.target.checked)}
                                    disabled={submitting || done}
                                />
                            }
                            label={t("news.composer.guidelineSwitch")}
                        />
                    )}

                    {done ? <Alert severity="success">{t("news.composer.saved")}</Alert> : null}
                </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={closeDialog} disabled={submitting}>
                    {t("common.cancel")}
                </Button>
                <Button variant="contained" onClick={submit} disabled={submitting || done}>
                    {existing ? t("news.composer.submitEdit") : t("news.composer.submit")}
                </Button>
            </DialogActions>
        </Dialog>
    );
};

export default NewsComposerDialog;
