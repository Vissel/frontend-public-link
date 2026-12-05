import React, { useCallback, useEffect, useState } from "react";
import { Alert, Button, Menu, MenuItem, Stack, Typography } from "@mui/material";
import { Link as RouterLink, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../AuthContext";
import PageContainer from "../components/PageContainer";
import SectionBlock from "../components/SectionBlock";
import CommentSection from "../components/comment/CommentSection";
import NewsPostCard from "../components/news/NewsPostCard";
import NewsComposerDialog from "../components/news/NewsComposerDialog";
import DeletePostDialog from "../components/news/DeletePostDialog";
import ModerationRequestDialog from "../components/news/ModerationRequestDialog";
import { MoreIcon } from "../components/news/NewsIcons";
import { ADMIN_ROLES, NEWS_AUTHOR_ROLES } from "../util/roles";
import { formatCommentDateTime } from "../util/commentFormat";
import { fetchPost, restorePost } from "../api/newsApi";
import { newsErrorMessage } from "../util/newsErrors";

/**
 * One post, public at /news/:postUuid: the full card (unclamped body, full
 * media, vote/share), the moderation story, and the discussion, plugged into
 * comment-app through its generic target pair — NEWS threads live as "POST",
 * guidelines as "GUIDELINE", both keyed by the post uuid.
 *
 * WHICH buttons appear is decided by the server: every PostDTO carries
 * canEdit / canDelete / canRequestModeration / canRestore computed from the row,
 * the roles this caller actually holds and server time. The page renders those
 * flags instead of re-deriving the 12 hour and 24 hour windows from timestamps,
 * which is what keeps the two from disagreeing across clock skew.
 *
 * An administrator additionally gets "request edit/delete" here, the only place
 * a moderation ask is raised (the management page is for reviewing them). The
 * poster sees the open ask as a banner with its reason and deadline, and can
 * satisfy it from this page.
 *
 * A deleted post is served as a tombstone: 200 with the deletion reason (and the
 * restore window for an administrator). The content, author and media stay
 * private, and the page still explains what happened because the direct link is
 * exactly what a reader follows from a chat message or an old email.
 */
const flag = (value, fallback) => (typeof value === "boolean" ? value : fallback);

const NewsPostPage = () => {
  const { postUuid } = useParams();
  const { t } = useTranslation();
  const { hasAnyRole, isAuthenticated, username } = useAuth();

  const [post, setPost] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [moderationOpen, setModerationOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await fetchPost(postUuid);
      setPost(data || null);
    } catch (e) {
      if (e?.response?.status === 404) setError(t("news.errors.notFound"));
      else setError(t("news.errors.load"));
    } finally {
      setLoading(false);
    }
  }, [postUuid, t]);

  useEffect(() => {
    load();
  }, [load]);

  const isAdmin = isAuthenticated && hasAnyRole(ADMIN_ROLES);
  const isAuthor =
    isAuthenticated && Boolean(post?.authorUsername) && post.authorUsername === username;
  const canAuthor = isAuthenticated && hasAnyRole(NEWS_AUTHOR_ROLES);

  const canEdit = flag(post?.canEdit, isAuthor && canAuthor);
  const canDelete = flag(post?.canDelete, isAuthor && canAuthor);
  const canRequestModeration = flag(post?.canRequestModeration, isAdmin);
  const canRestore = flag(post?.canRestore, false);
  const asAdmin = isAdmin && !isAuthor;
  const hasActions = canEdit || canDelete || canRequestModeration;

  const closeMenu = () => setMenuAnchor(null);

  const restore = async () => {
    if (!post) return;
    setWorking(true);
    setError("");
    try {
      const { data } = await restorePost(post.uuid, {
        deletionGeneration: post.deletionGeneration,
        expectedVersion: post.version,
      });
      setPost(data || null);
    } catch (e) {
      setError(newsErrorMessage(e, t));
    } finally {
      setWorking(false);
    }
  };

  const pendingRequest = post?.pendingRequest || null;
  const pendingAction = pendingRequest
    ? pendingRequest.action === "DELETE"
      ? t("news.popup.actionDelete")
      : t("news.popup.actionEdit")
    : "";

  return (
    <PageContainer maxWidth="md">
      <Stack spacing={3}>
        {error ? (
          <Alert severity="error" onClose={() => setError("")}>
            {error}
          </Alert>
        ) : null}

        {loading ? (
          <Typography variant="body2" color="text.secondary">
            {t("news.loading")}
          </Typography>
        ) : post ? (
          <>
            {hasActions && !post.deleted ? (
              <Stack direction="row" justifyContent="flex-end" sx={{ mt: -1 }}>
                <Button
                  size="small"
                  onClick={(event) => setMenuAnchor(event.currentTarget)}
                  startIcon={<MoreIcon />}
                >
                  {t("news.actions")}
                </Button>
                <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={closeMenu}>
                  {canEdit ? (
                    <MenuItem
                      onClick={() => {
                        closeMenu();
                        setEditOpen(true);
                      }}
                    >
                      {t("news.edit")}
                    </MenuItem>
                  ) : null}
                  {canRequestModeration ? (
                    <MenuItem
                      onClick={() => {
                        closeMenu();
                        setModerationOpen(true);
                      }}
                    >
                      {t("news.requestModeration")}
                    </MenuItem>
                  ) : null}
                  {canDelete ? (
                    <MenuItem
                      onClick={() => {
                        closeMenu();
                        setDeleteOpen(true);
                      }}
                    >
                      {t("news.delete")}
                    </MenuItem>
                  ) : null}
                </Menu>
              </Stack>
            ) : null}

            {/* The poster's own open ask: reason, deadline, and the one action
                that satisfies it. Showing it here means acting on it never
                requires remembering which notification it came from. */}
            {pendingRequest && !post.deleted ? (
              <Alert
                severity="warning"
                action={
                  pendingRequest.action === "EDIT" && canEdit ? (
                    <Button color="inherit" size="small" onClick={() => setEditOpen(true)}>
                      {t("news.edit")}
                    </Button>
                  ) : pendingRequest.action === "DELETE" && canDelete ? (
                    <Button color="inherit" size="small" onClick={() => setDeleteOpen(true)}>
                      {t("news.delete")}
                    </Button>
                  ) : null
                }
              >
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                  {t("news.pendingBanner", {
                    action: pendingAction,
                    deadline: formatCommentDateTime(pendingRequest.deadlineAt),
                  })}
                </Typography>
                {pendingRequest.reason ? (
                  <Typography variant="body2">{pendingRequest.reason}</Typography>
                ) : null}
              </Alert>
            ) : null}

            <NewsPostCard post={post} variant="detail" />

            {post.editedAt ? (
              <Typography variant="caption" color="text.secondary" sx={{ mt: -2 }}>
                {t("news.lastEdited", {
                  when: formatCommentDateTime(post.editedAt),
                  who: post.lastEditedBy || post.authorUsername || "\u2014",
                })}
              </Typography>
            ) : null}

            {isAuthor && !post.deleted && !canDelete ? (
              <Alert severity="info">{t("news.errors.windowClosed")}</Alert>
            ) : null}

            {post.deleted ? (
              <Stack spacing={1.5}>
                {canRestore ? (
                  <Button
                    variant="contained"
                    onClick={restore}
                    disabled={working}
                    sx={{ alignSelf: "flex-start" }}
                  >
                    {t("news.restore")}
                  </Button>
                ) : null}
                <Button
                  component={RouterLink}
                  to="/news"
                  variant="outlined"
                  sx={{ alignSelf: "flex-start" }}
                >
                  {t("news.backToFeed")}
                </Button>
              </Stack>
            ) : (
              <SectionBlock title={t("comment.title")}>
                <CommentSection
                  targetType={post.type === "GUIDELINE" ? "GUIDELINE" : "POST"}
                  targetId={post.uuid}
                  showTitle={false}
                />
              </SectionBlock>
            )}
          </>
        ) : (
          <Button component={RouterLink} to="/news" variant="outlined" sx={{ alignSelf: "flex-start" }}>
            {t("news.backToFeed")}
          </Button>
        )}
      </Stack>

      <NewsComposerDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        asAdmin={asAdmin}
        existing={post}
        onSaved={(saved) => setPost(saved)}
        onStale={() => {
          setEditOpen(false);
          load();
        }}
      />

      <DeletePostDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        post={post}
        admin={asAdmin}
        onDeleted={(updated) => {
          if (updated) setPost(updated);
          else load();
        }}
        onStale={() => {
          setDeleteOpen(false);
          load();
        }}
      />

      <ModerationRequestDialog
        open={moderationOpen}
        onClose={() => setModerationOpen(false)}
        post={post}
        onCreated={() => load()}
        onStale={() => {
          setModerationOpen(false);
          load();
        }}
      />
    </PageContainer>
  );
};

export default NewsPostPage;
