import React, { useCallback, useEffect, useRef, useState } from "react";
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
import { computeCollage } from "../../util/newsCollage";
import {
  createGuideline,
  createPost,
  editPost,
  newsFileUrl,
} from "../../api/newsApi";
import { CloseIcon } from "./NewsIcons";

const MAX_IMAGES = 4;

/**
 * Create/edit dialog for news posts. One dialog serves three modes:
 *  - new NEWS post (any signed-in user, images allowed),
 *  - new GUIDELINE (admin switch, POST /api/v1/admin/posts),
 *  - edit of an existing post (title/body only; images are immutable in v1).
 *
 * Image picks are previewed through the SAME computeCollage the feed card
 * uses, reading each file's natural dimensions client-side, so what the
 * author composes is exactly what readers will lay out.
 *
 * Follows the repo's submit-then-close standard: on success the dialog
 * flashes a confirmation and auto-closes via useDelayedClose; failures stay
 * open with the mapped server reason.
 */
const NewsComposerDialog = ({ open, onClose, isAdmin = false, existing = null, onSaved }) => {
  const { t } = useTranslation();
  const fileInputRef = useRef(null);
  const { schedule, cancel } = useDelayedClose(onClose);
  // Full-bleed on a phone (the repo's dialog rule); a sheet on tablets up.
  const isSmall = useMediaQuery((theme) => theme.breakpoints.down("md"));

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [asGuideline, setAsGuideline] = useState(false);
  const [previews, setPreviews] = useState([]); // {file, url, widthPx, heightPx}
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
    setPreviews((existing?.images || []).map((image) => ({
      serverUrl: image.url,
      widthPx: image.widthPx,
      heightPx: image.heightPx,
    })));
    setSubmitting(false);
    setDone(false);
    setError("");
  }, [open, existing, cancel]);

  const addFiles = useCallback((fileList) => {
    const incoming = Array.from(fileList || []).filter((file) => file.type.startsWith("image/"));
    if (incoming.length === 0) return;
    setPreviews((current) => {
      const next = [...current];
      for (const file of incoming) {
        if (next.length >= MAX_IMAGES) break;
        const url = URL.createObjectURL(file);
        const probe = new window.Image();
        const entry = { file, url, widthPx: 0, heightPx: 0 };
        probe.onload = () => {
          entry.widthPx = probe.naturalWidth;
          entry.heightPx = probe.naturalHeight;
          setPreviews((list) => [...list]);
        };
        probe.src = url;
        next.push(entry);
      }
      return next;
    });
  }, []);

  const removePreview = (index) => {
    setPreviews((current) => {
      const target = current[index];
      if (target?.url) URL.revokeObjectURL(target.url);
      return current.filter((_, i) => i !== index);
    });
  };

  const submit = async () => {
    if (!title.trim()) {
      setError(t("news.errors.title"));
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      let saved;
      if (existing) {
        const { data } = await editPost(existing.uuid, { title: title.trim(), body });
        saved = data;
      } else {
        const fd = new FormData();
        fd.append("title", title.trim());
        if (body.trim()) fd.append("body", body);
        previews.forEach((preview) => {
          if (preview.file) fd.append("files", preview.file);
        });
        const { data } = asGuideline && isAdmin
          ? await createGuideline(fd)
          : await createPost(fd);
        saved = data;
      }
      setDone(true);
      if (onSaved) onSaved(saved);
      schedule();
    } catch (e) {
      const status = e?.response?.status;
      if (status === 413) setError(t("news.errors.tooLarge"));
      else if (status === 415) setError(t("news.errors.filetype"));
      // 401 and 403 mean different things now that authoring needs a role: the first
      // is a session that lapsed, the second is a signed-in account that simply may not
      // publish. Telling a writer-less buyer to "please sign in" sends them to log in
      // again and get refused a second time.
      else if (status === 401) setError(t("news.errors.forbidden"));
      else if (status === 403) setError(t("news.errors.notAuthor"));
      else setError(t("news.errors.submit"));
    } finally {
      setSubmitting(false);
    }
  };

  const closeDialog = () => {
    cancel();
    onClose();
  };

  // Client-side collage preview from the picked files' natural dimensions
  // (the same layout function the feed card runs on server data).
  const previewLayout = computeCollage(previews);

  return (
    <>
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
              onChange={(e) => setTitle(e.target.value)}
              inputProps={{ maxLength: 300 }}
              autoComplete="off"
              autoCapitalize="sentences"
              enterKeyHint="next"
              disabled={submitting || done}
            />

            <TextField
              label={t("news.composer.body")}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              multiline
              minRows={5}
              inputProps={{ maxLength: 10000 }}
              autoComplete="off"
              enterKeyHint="send"
              disabled={submitting || done}
            />

            {!existing && (
              <Box>
                <Button
                  variant="outlined"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={submitting || done || previews.length >= MAX_IMAGES}
                >
                  {t("news.composer.addImages")}
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  hidden
                  onChange={(e) => {
                    addFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.5 }}>
                  {t("news.composer.imageHint", { max: MAX_IMAGES })}
                </Typography>

                {previewLayout && (
                  <Box
                    sx={{
                      display: "grid",
                      gridTemplateColumns: previewLayout.templateColumns,
                      gridTemplateRows: previewLayout.templateRows,
                      gap: 1,
                      mt: 1.5,
                      position: "relative",
                    }}
                  >
                    {previews.map((preview, index) => {
                      const cell = previewLayout.cells[index] || {};
                      return (
                        <Box
                          key={preview.url || `server-${index}`}
                          sx={{
                            position: "relative",
                            gridColumn: cell.gridColumn,
                            gridRow: cell.gridRow,
                            aspectRatio: cell.aspect,
                            borderRadius: 1,
                            overflow: "hidden",
                            minHeight: 0,
                          }}
                        >
                          <Box
                            component="img"
                            src={preview.url || newsFileUrl(preview.serverUrl)}
                            alt=""
                            sx={{
                              position: "absolute",
                              inset: 0,
                              width: "100%",
                              height: "100%",
                              objectFit: "cover",
                            }}
                          />
                          {!submitting && !done && (
                            <IconButton
                              size="small"
                              aria-label={t("news.composer.removeImage")}
                              onClick={() => removePreview(index)}
                              sx={{
                                position: "absolute",
                                top: 4,
                                right: 4,
                                bgcolor: "rgba(255,255,255,0.85)",
                              }}
                            >
                              <CloseIcon />
                            </IconButton>
                          )}
                        </Box>
                      );
                    })}
                  </Box>
                )}
              </Box>
            )}

            {!existing && isAdmin && (
              <FormControlLabel
                control={
                  <Checkbox
                    checked={asGuideline}
                    onChange={(e) => setAsGuideline(e.target.checked)}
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
    </>
  );
};

export default NewsComposerDialog;
