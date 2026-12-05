import React, { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../AuthContext";
import CommentComposer from "./CommentComposer";
import CommentItem from "./CommentItem";
import {
  deleteComment,
  editComment,
  fetchComments,
  fetchReplies,
  moderateDeleteComment,
  postComment,
} from "../../api/commentApi";
import { buildCommentTree } from "../../util/commentFormat";
import { ADMIN_ROLES } from "../../util/roles";

const PAGE_SIZE = 20;

const buildFormData = ({ targetType, targetId, parentUuid, content, files }) => {
  const fd = new FormData();
  fd.append("targetType", targetType);
  fd.append("targetId", targetId);
  if (parentUuid) fd.append("parentUuid", parentUuid);
  if (content) fd.append("content", content);
  (files || []).forEach((file) => fd.append("files", file));
  return fd;
};

/**
 * Reusable comment section for any target: pass targetType ("PRODUCT", "POST",
 * "GUIDELINE") and targetId. It owns all data fetching, ordering, threading and
 * write actions, so future post/guideline pages mount it with different props
 * and change nothing here.
 *
 * Ordering comes straight from the server (newest activity first, a reply lifts
 * its whole tree), so this component only renders the returned order.
 */
const CommentSection = ({ targetType, targetId, title, showTitle = true, limit = PAGE_SIZE }) => {
  const { t } = useTranslation();
  const { isAuthenticated, username, hasAnyRole } = useAuth();
  const isAdmin = hasAnyRole(ADMIN_ROLES);

  const [roots, setRoots] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [workingUuid, setWorkingUuid] = useState("");
  // uuid -> { replies: [flat], loaded: bool, loading: bool }
  const [threads, setThreads] = useState({});
  const [error, setError] = useState("");
  // The comment an administrator is about to remove, plus the reason the thread
  // will show in its place.
  const [moderatorTarget, setModeratorTarget] = useState(null);
  const [moderatorReason, setModeratorReason] = useState("");
  const [moderatorError, setModeratorError] = useState("");
  const [moderatorBusy, setModeratorBusy] = useState(false);

  const load = useCallback(async () => {
    if (!targetId) return;
    setLoading(true);
    setError("");
    try {
      const { data } = await fetchComments({ targetType, targetId, limit });
      setRoots(data?.items || []);
      setNextCursor(data?.nextCursor || null);
      setThreads({});
    } catch (e) {
      setError(t("comment.errors.load"));
    } finally {
      setLoading(false);
    }
  }, [targetType, targetId, limit, t]);

  useEffect(() => {
    load();
  }, [load]);

  const loadMoreRoots = async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const { data } = await fetchComments({ targetType, targetId, cursor: nextCursor, limit });
      setRoots((prev) => [...prev, ...(data?.items || [])]);
      setNextCursor(data?.nextCursor || null);
    } catch (e) {
      setError(t("comment.errors.load"));
    } finally {
      setLoadingMore(false);
    }
  };

  const loadReplies = useCallback(
    async (rootUuid) => {
      setThreads((prev) => ({ ...prev, [rootUuid]: { ...(prev[rootUuid] || {}), loading: true } }));
      try {
        const { data } = await fetchReplies(rootUuid);
        const replies = data?.replies || [];
        setThreads((prev) => ({
          ...prev,
          [rootUuid]: { replies, loaded: true, loading: false },
        }));
      } catch (e) {
        setThreads((prev) => ({
          ...prev,
          [rootUuid]: { ...(prev[rootUuid] || {}), loading: false },
        }));
        setError(t("comment.errors.load"));
      }
    },
    [t]
  );

  // After any write, the ordering (a reply lifts its tree) and reply counts can
  // change, so reload the roots and any thread already expanded.
  const refresh = useCallback(async () => {
    const expanded = Object.keys(threads).filter((uuid) => threads[uuid]?.loaded);
    const { data } = await fetchComments({ targetType, targetId, limit });
    setRoots(data?.items || []);
    setNextCursor(data?.nextCursor || null);
    const nextThreads = {};
    await Promise.all(
      expanded.map(async (uuid) => {
        try {
          const res = await fetchReplies(uuid);
          nextThreads[uuid] = { replies: res.data?.replies || [], loaded: true, loading: false };
        } catch (e) {
          /* leave this thread collapsed if its refresh failed */
        }
      })
    );
    setThreads((prev) => {
      // keep any thread not reloaded as-is, override the refreshed ones
      const merged = { ...prev };
      expanded.forEach((uuid) => {
        if (nextThreads[uuid]) merged[uuid] = nextThreads[uuid];
      });
      return merged;
    });
  }, [threads, targetType, targetId, limit]);

  const submitRoot = async ({ content, files }) => {
    if (!isAuthenticated) return;
    setSubmitting(true);
    setError("");
    try {
      await postComment(buildFormData({ targetType, targetId, content, files }));
      await refresh();
    } catch (e) {
      setError(writeErrorMessage(e, t));
    } finally {
      setSubmitting(false);
    }
  };

  const submitReply = async (parent, { content, files }) => {
    setWorkingUuid(parent.uuid);
    setError("");
    try {
      await postComment(
        buildFormData({ targetType, targetId, parentUuid: parent.uuid, content, files })
      );
      await refresh();
    } catch (e) {
      setError(writeErrorMessage(e, t));
    } finally {
      setWorkingUuid("");
    }
  };

  const submitEdit = async (comment, content) => {
    setWorkingUuid(comment.uuid);
    setError("");
    try {
      await editComment(comment.uuid, content);
      await refresh();
    } catch (e) {
      setError(writeErrorMessage(e, t));
    } finally {
      setWorkingUuid("");
    }
  };

  const submitDelete = async (comment) => {
    if (!window.confirm(t("comment.deleteConfirm"))) return;
    setWorkingUuid(comment.uuid);
    setError("");
    try {
      await deleteComment(comment.uuid);
      await refresh();
    } catch (e) {
      setError(writeErrorMessage(e, t));
    } finally {
      setWorkingUuid("");
    }
  };

  // Administrator removal: a real reason is stored and rendered in place, and
  // the version the admin saw is echoed back so a stale click cannot remove
  // content that was edited in the meantime.
  const openModeration = (comment) => {
    setModeratorTarget(comment);
    setModeratorReason(t("comment.moderateDefaultReason"));
    setModeratorError("");
  };

  const closeModeration = () => {
    if (moderatorBusy) return;
    setModeratorTarget(null);
  };

  const submitModeration = async () => {
    if (!moderatorTarget) return;
    setModeratorBusy(true);
    setModeratorError("");
    try {
      await moderateDeleteComment(moderatorTarget.uuid, {
        reason: moderatorReason.trim() || t("comment.moderateDefaultReason"),
        expectedVersion: moderatorTarget.version,
      });
      setModeratorTarget(null);
      await refresh();
    } catch (e) {
      setModeratorError(writeErrorMessage(e, t, "comment.errors.moderate"));
    } finally {
      setModeratorBusy(false);
    }
  };

  return (
    <Stack spacing={1.5}>
      {showTitle ? (
        <Typography variant="h4">{title || t("comment.title")}</Typography>
      ) : null}

      {error ? (
        <Alert severity="error" onClose={() => setError("")}>
          {error}
        </Alert>
      ) : null}

      {/* New-comment composer: a signed-in user posts; an anonymous buyer sees a
          login hint instead (reads are public, writes need the gateway JWT). */}
      {isAuthenticated ? (
        <Box>
          <CommentComposer onSubmit={submitRoot} working={submitting} submitLabelKey="comment.post" />
        </Box>
      ) : (
        <Alert severity="info">{t("comment.loginToComment")}</Alert>
      )}

      <Divider />

      {loading ? (
        <Typography variant="body2" color="text.secondary">
          {t("comment.loading")}
        </Typography>
      ) : roots.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          {t("comment.empty")}
        </Typography>
      ) : (
        <Stack divider={<Divider flexItem />} spacing={0.5}>
          {roots.map((root) => {
            const thread = threads[root.uuid];
            const flat = thread?.replies ?? root.previewReplies ?? [];
            const loaded = thread?.loaded ?? (root.previewReplies?.length ?? 0) >= (root.replyCount ?? 0);
            return (
              <CommentItem
                key={root.uuid}
                comment={root}
                isRoot
                childrenNodes={buildCommentTree(flat)}
                replyCount={root.replyCount ?? 0}
                repliesLoaded={loaded}
                loadingReplies={Boolean(thread?.loading)}
                onLoadReplies={(c) => loadReplies(c.uuid)}
                canPost={isAuthenticated}
                canModerate={isAdmin}
                currentUser={username}
                onReply={submitReply}
                onEdit={submitEdit}
                onDelete={submitDelete}
                onModerateDelete={openModeration}
                workingUuid={workingUuid}
              />
            );
          })}
        </Stack>
      )}

      {nextCursor ? (
        <Button onClick={loadMoreRoots} disabled={loadingMore} sx={{ alignSelf: "center", fontWeight: 600 }}>
          {loadingMore ? t("comment.loading") : t("comment.loadMore")}
        </Button>
      ) : null}

      <Dialog
        open={Boolean(moderatorTarget)}
        onClose={closeModeration}
        maxWidth="sm"
        fullWidth
        PaperProps={{ sx: { borderRadius: 3 } }}
      >
        <DialogTitle>{t("comment.moderateDeleteTitle")}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            {moderatorError ? (
              <Alert severity="error" onClose={() => setModeratorError("")}>
                {moderatorError}
              </Alert>
            ) : null}
            <Typography variant="body2" color="text.secondary">
              {t("comment.moderateDeleteBody")}
            </Typography>
            {moderatorTarget?.content ? (
              <Typography variant="body2" sx={{ fontStyle: "italic", wordBreak: "break-word" }}>
                {moderatorTarget.content}
              </Typography>
            ) : null}
            <TextField
              label={t("comment.moderateReason")}
              value={moderatorReason}
              onChange={(event) => setModeratorReason(event.target.value)}
              multiline
              minRows={3}
              inputProps={{ maxLength: 500 }}
              helperText={t("comment.moderateReasonHint")}
              autoComplete="off"
              enterKeyHint="done"
              disabled={moderatorBusy}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={closeModeration} disabled={moderatorBusy}>
            {t("common.cancel")}
          </Button>
          <Button color="error" variant="contained" onClick={submitModeration} disabled={moderatorBusy}>
            {t("comment.moderateSubmit")}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
};

/** Map a write failure's server status onto a localised reason. */
const writeErrorMessage = (e, t, fallbackKey = "comment.errors.submit") => {
  const status = e?.response?.status;
  const code = e?.response?.data?.code;
  // The attachment-limit endpoints answer with a stable code the composer maps
  // to the exact rule that broke, so prefer it over the bare status.
  if (code === "COMMENT_ATTACHMENT_COUNT_EXCEEDED") {
    return t("comment.errors.tooManyFiles", { max: e?.response?.data?.limits?.maxAttachments ?? 3 });
  }
  if (code === "COMMENT_ATTACHMENT_BYTES_EXCEEDED") {
    return t("comment.errors.combinedSize", { max: "1 MB" });
  }
  if (code === "COMMENT_ATTACHMENT_TYPE_UNSUPPORTED") {
    return t("comment.errors.filetype");
  }
  if (status === 401 || status === 403) return t("comment.errors.forbidden");
  if (status === 409) return t("comment.errors.stale");
  if (status === 413) return t("comment.errors.combinedSize", { max: "1 MB" });
  if (status === 415) return t("comment.errors.filetype");
  return t(fallbackKey);
};

export default CommentSection;
