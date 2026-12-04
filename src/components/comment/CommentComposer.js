import React, { useRef, useState } from "react";
import {
  Box,
  Button,
  Chip,
  IconButton,
  Stack,
  SvgIcon,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";

const AttachSvgIcon = (props) => (
  <SvgIcon {...props} viewBox="0 0 24 24">
    <path d="M16.5 6v11.5c0 2.21-1.79 4-4 4s-4-1.79-4-4V5c0-1.38 1.12-2.5 2.5-2.5s2.5 1.12 2.5 2.5v10.5c0 .55-.45 1-1 1s-1-.45-1-1V6H10v9.5c0 1.38 1.12 2.5 2.5 2.5s2.5-1.12 2.5-2.5V5c0-2.21-1.79-4-4-4S7 2.79 7 5v12.5c0 3.04 2.46 5.5 5.5 5.5s5.5-2.46 5.5-5.5V6h-1.5z" />
  </SvgIcon>
);

// Aggregate attachment rule, mirroring CommentAttachmentPolicy on the server:
// at most 3 files whose COMBINED raw size stays under 1 MB (decimal, 1 000 000
// bytes; multipart framing excluded). The server re-checks and refuses earlier
// uploads that were valid under the old per-file 5/10 MB limits — those stay
// readable but no new over-limit comment can be posted.
const MAX_FILES = 3;
const MAX_TOTAL_BYTES = 1_000_000;
const ALLOWED_EXTENSIONS = [
  "png", "jpg", "jpeg", "webp", "gif",
  "pdf", "txt", "csv", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
];

const extensionOf = (name = "") => {
  const dot = name.lastIndexOf(".");
  return dot < 0 || dot === name.length - 1 ? "" : name.slice(dot + 1).toLowerCase();
};
const isAllowedFile = (file) =>
  ALLOWED_EXTENSIONS.includes(extensionOf(file.name))
  || String(file.type || "").startsWith("image/");

const isImageFile = (file) =>
  ["png", "jpg", "jpeg", "webp", "gif"].includes(extensionOf(file.name))
  || String(file.type || "").startsWith("image/");

// Decimal units so 1 000 000 renders as "1 MB", never the "0 MB"/"977 KB" a
// binary formatter gives for the same product limit.
const formatBytes = (size) => {
  const bytes = Number(size || 0);
  if (bytes >= 1_000_000) {
    const mb = bytes / 1_000_000;
    return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
  }
  if (bytes >= 1000) {
    return `${Math.round(bytes / 1000)} KB`;
  }
  return `${bytes} B`;
};

/**
 * Comment / reply composer: a multiline box, an attach button (allow-listed
 * types, at most 3 files whose combined size stays under 1 MB — the same
 * aggregate surface the backend re-validates), thumbnail previews, and a submit
 * that emits FormData.
 *
 * When the visitor is not signed in, the composer is replaced by a hint: reads
 * are public but only a signed-in user may post. The parent owns the actual
 * network call; this component only reports a ready payload via onSubmit.
 */
const CommentComposer = ({
  onSubmit,
  onCancel,
  isReply = false,
  submitLabelKey = "comment.post",
  initialValue = "",
  working = false,
  disabled = false,
}) => {
  const { t } = useTranslation();
  const [content, setContent] = useState(initialValue);
  const [files, setFiles] = useState([]);
  const [error, setError] = useState("");
  const inputRef = useRef(null);

  const totalBytes = files.reduce((sum, file) => sum + (file.size || 0), 0);

  const addFiles = (incoming) => {
    const list = Array.from(incoming || []);
    if (!list.length) return;
    // Atomic per batch: an invalid selection adds nothing and keeps the prior
    // picks, so the composer can never hold a set the server would refuse.
    if (files.length + list.length > MAX_FILES) {
      setError(t("comment.errors.tooManyFiles", { max: MAX_FILES }));
      return;
    }
    const invalidType = list.find((file) => !isAllowedFile(file));
    if (invalidType) {
      setError(t("comment.errors.filetype"));
      return;
    }
    const incomingBytes = list.reduce((sum, file) => sum + (file.size || 0), 0);
    if (totalBytes + incomingBytes > MAX_TOTAL_BYTES) {
      setError(t("comment.errors.combinedSize", { max: formatBytes(MAX_TOTAL_BYTES) }));
      return;
    }
    setError("");
    setFiles([...files, ...list]);
  };

  const removeFile = (index) => {
    setFiles(files.filter((_, i) => i !== index));
    setError("");
  };

  const handleSubmit = () => {
    const trimmed = content.trim();
    if (!trimmed && files.length === 0) {
      setError(t("comment.errors.empty"));
      return;
    }
    if (trimmed.length > 5000) {
      setError(t("comment.errors.tooLong"));
      return;
    }
    if (files.length > MAX_FILES || totalBytes > MAX_TOTAL_BYTES) {
      setError(t("comment.errors.combinedSize", { max: formatBytes(MAX_TOTAL_BYTES) }));
      return;
    }
    setError("");
    onSubmit({ content: trimmed, files });
  };

  const reset = () => {
    setContent("");
    setFiles([]);
    setError("");
  };

  return (
    <Stack spacing={1}>
      <TextField
        multiline
        minRows={isReply ? 1 : 2}
        maxRows={4}
        value={content}
        disabled={disabled || working}
        onChange={(e) => setContent(e.target.value)}
        placeholder={t(isReply ? "comment.replyPlaceholder" : "comment.placeholder")}
        sx={{ bgcolor: "background.paper" }}
        inputProps={{ "aria-label": t(isReply ? "comment.replyPlaceholder" : "comment.placeholder") }}
      />

      {files.length > 0 && (
        <Stack spacing={0.5}>
          <Typography variant="caption" color="text.secondary">
            {t("comment.attachmentUsage", {
              count: files.length,
              max: MAX_FILES,
              used: formatBytes(totalBytes),
              total: formatBytes(MAX_TOTAL_BYTES),
            })}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
            {files.map((file, index) => (
              <Chip
                key={`${file.name}-${index}`}
                size="small"
                label={`${file.name} · ${formatBytes(file.size)}`}
                onDelete={() => removeFile(index)}
                onClick={isImageFile(file) ? () => window.open(URL.createObjectURL(file), "_blank", "noopener,noreferrer") : undefined}
              />
            ))}
          </Stack>
        </Stack>
      )}

      {error ? (
        <Typography variant="caption" color="error">
          {error}
        </Typography>
      ) : null}

      <Stack direction="row" spacing={1} alignItems="center">
        <Tooltip title={t("comment.attach")}>
          <span>
            <IconButton
              size="small"
              onClick={() => inputRef.current?.click()}
              disabled={disabled || working || files.length >= MAX_FILES}
            >
              <AttachSvgIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
        <input
          ref={inputRef}
          type="file"
          hidden
          multiple
          data-testid="comment-file-input"
          accept={ALLOWED_EXTENSIONS.map((ext) => `.${ext}`).join(",")}
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <Box sx={{ flex: 1 }} />
        {onCancel ? (
          <Button size="small" onClick={() => { reset(); onCancel(); }} disabled={working}>
            {t("common.cancel")}
          </Button>
        ) : null}
        <Button
          size="small"
          variant="contained"
          onClick={handleSubmit}
          disabled={disabled || working}
          sx={{ borderRadius: 2 }}
        >
          {working ? t("common.submitting") : t(submitLabelKey)}
        </Button>
      </Stack>
    </Stack>
  );
};

export default CommentComposer;
