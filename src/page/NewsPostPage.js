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
import { MoreIcon } from "../components/news/NewsIcons";
import { NEWS_AUTHOR_ROLES } from "../util/roles";
import { deletePost, fetchPost } from "../api/newsApi";

/**
 * One post, public at /news/:postUuid: the full card (unclamped body, full
 * collage, vote/share) plus the discussion, plugged into comment-app through
 * its generic target pair — NEWS threads live as "POST", guidelines as
 * "GUIDELINE", both keyed by the post uuid. No comment-app change was needed.
 *
 * The author sees an overflow menu with the two author-only actions (edit,
 * soft delete); everyone else sees the same page read-only, anonymous
 * included — the gateway permits these reads exactly so the share link works
 * for people who never signed in.
 *
 * The menu additionally requires an authoring role. Someone who posted before the
 * WRITER gate existed is still the author, but the gateway now refuses their edit and
 * delete - showing them working buttons would be a dead end, so the actions are hidden
 * and the post stays readable.
 */
const NewsPostPage = () => {
  const { postUuid } = useParams();
  const { t } = useTranslation();
  const { hasAnyRole, isAuthenticated, username } = useAuth();

  const [post, setPost] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [menuAnchor, setMenuAnchor] = useState(null);
  const [editOpen, setEditOpen] = useState(false);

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

  const isAuthor =
    isAuthenticated && post?.authorUsername && post.authorUsername === username;
  const canModify = isAuthor && hasAnyRole(NEWS_AUTHOR_ROLES);

  const onDelete = async () => {
    setMenuAnchor(null);
    if (!window.confirm(t("news.deleteConfirm"))) return;
    try {
      await deletePost(post.uuid);
      await load();
    } catch (e) {
      setError(t("news.errors.submit"));
    }
  };

  return (
    <PageContainer maxWidth="md">
      <Stack spacing={3}>
        {error ? (
          <Alert severity="error">{error}</Alert>
        ) : null}

        {loading ? (
          <Typography variant="body2" color="text.secondary">
            {t("news.loading")}
          </Typography>
        ) : post ? (
          <>
            <Stack direction="row" justifyContent="flex-end" sx={{ mt: -1 }}>
              {canModify && (
                <Button
                  size="small"
                  onClick={(event) => setMenuAnchor(event.currentTarget)}
                  startIcon={<MoreIcon />}
                >
                  {t("news.actions")}
                </Button>
              )}
              <Menu
                anchorEl={menuAnchor}
                open={Boolean(menuAnchor)}
                onClose={() => setMenuAnchor(null)}
              >
                <MenuItem
                  onClick={() => {
                    setMenuAnchor(null);
                    setEditOpen(true);
                  }}
                >
                  {t("news.edit")}
                </MenuItem>
                <MenuItem onClick={onDelete}>{t("news.delete")}</MenuItem>
              </Menu>
            </Stack>

            <NewsPostCard post={post} variant="detail" onPostChange={setPost} />

            <SectionBlock title={t("comment.title")}>
              <CommentSection
                targetType={post.type === "GUIDELINE" ? "GUIDELINE" : "POST"}
                targetId={post.uuid}
                showTitle={false}
              />
            </SectionBlock>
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
        existing={post}
        onSaved={(saved) => setPost(saved)}
      />
    </PageContainer>
  );
};

export default NewsPostPage;
