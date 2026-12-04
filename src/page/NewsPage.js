import React, { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Stack,
  Tab,
  Tabs,
  Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import { useAuth } from "../AuthContext";
import PageContainer from "../components/PageContainer";
import SectionBlock from "../components/SectionBlock";
import NewsPostCard from "../components/news/NewsPostCard";
import NewsComposerDialog from "../components/news/NewsComposerDialog";
import { ADMIN_ROLES, NEWS_AUTHOR_ROLES } from "../util/roles";
import { fetchFeed } from "../api/newsApi";

const PAGE_SIZE = 10;

/**
 * The public community feed (route /news): pinned guidelines on top, then a
 * keyset-paged list of posts sorted by New or Top, exactly like the Reddit
 * reference's "Best / Everywhere" bar reduced to what this product needs.
 *
 * Reads and votes are permit-all, so anonymous visitors see and rate everything.
 * Authoring is not: the gateway requires WRITER or an admin role, so the composer
 * appears only for those accounts. A signed-in reader without it is told why the
 * button is missing rather than left to discover it from a 403.
 */
const NewsPage = () => {
  const { t } = useTranslation();
  const { isAuthenticated, hasAnyRole } = useAuth();
  const isAdmin = hasAnyRole(ADMIN_ROLES);
  const canPost = isAuthenticated && hasAnyRole(NEWS_AUTHOR_ROLES);

  const [sort, setSort] = useState("new");
  const [guidelines, setGuidelines] = useState([]);
  const [posts, setPosts] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await fetchFeed({ sort, limit: PAGE_SIZE });
      setGuidelines(data?.guidelines || []);
      setPosts(data?.posts || []);
      setNextCursor(data?.nextCursor || null);
    } catch (e) {
      setError(t("news.errors.load"));
    } finally {
      setLoading(false);
    }
  }, [sort, t]);

  useEffect(() => {
    load();
  }, [load]);

  const loadMore = async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const { data } = await fetchFeed({ sort, cursor: nextCursor, limit: PAGE_SIZE });
      setPosts((prev) => [...prev, ...(data?.posts || [])]);
      setNextCursor(data?.nextCursor || null);
    } catch (e) {
      setError(t("news.errors.load"));
    } finally {
      setLoadingMore(false);
    }
  };

  // A brand-new post belongs on the first page of the "new" feed; the rest of
  // the page (and the guideline band) is exactly what the server would return,
  // so a full reload only happens on errors, not on success.
  const onCreated = (created) => {
    if (created?.type === "GUIDELINE") {
      setGuidelines((prev) => [created, ...prev]);
    } else {
      setPosts((prev) => [created, ...prev]);
    }
  };

  const reconcile = (updated) => {
    setPosts((prev) => prev.map((post) => (post.uuid === updated.uuid ? updated : post)));
  };

  return (
    <PageContainer maxWidth="md">
      <Stack spacing={3}>
        <SectionBlock
          title={t("news.title")}
          description={t("news.subtitle")}
          action={
            canPost ? (
              <Button variant="contained" onClick={() => setComposerOpen(true)}>
                {t("news.create")}
              </Button>
            ) : null
          }
        >
          <Tabs
            value={sort}
            onChange={(event, value) => setSort(value)}
            variant="scrollable"
            scrollButtons="auto"
            allowScrollButtonsMobile
            sx={{ minHeight: 44 }}
          >
            <Tab value="new" label={t("news.tabNew")} />
            <Tab value="top" label={t("news.tabTop")} />
          </Tabs>

          {error ? (
            <Alert severity="error" onClose={() => setError("")}>
              {error}
            </Alert>
          ) : null}

          {!isAuthenticated && (
            <Alert severity="info">{t("news.loginToPost")}</Alert>
          )}

          {/* A buyer has an account but not the authoring role. Saying so stops the
              absent button reading as a broken page. */}
          {isAuthenticated && !canPost && (
            <Alert severity="info">{t("news.noPostPermission")}</Alert>
          )}

          {guidelines.length > 0 && (
            <Box>
              <Typography variant="overline" color="primary" sx={{ fontWeight: 700 }}>
                {t("news.guidelines")}
              </Typography>
              <Stack spacing={1.5} sx={{ mt: 1 }}>
                {guidelines.map((post) => (
                  <NewsPostCard
                    key={post.uuid}
                    post={post}
                    variant="feed"
                    onPostChange={reconcile}
                  />
                ))}
              </Stack>
            </Box>
          )}

          {loading ? (
            <Typography variant="body2" color="text.secondary">
              {t("news.loading")}
            </Typography>
          ) : posts.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {t("news.empty")}
            </Typography>
          ) : (
            <Stack spacing={1.5}>
              {posts.map((post) => (
                <NewsPostCard
                  key={post.uuid}
                  post={post}
                  variant="feed"
                  onPostChange={reconcile}
                />
              ))}
            </Stack>
          )}

          {nextCursor && !loading && (
            <Button
              onClick={loadMore}
              disabled={loadingMore}
              sx={{ alignSelf: "center", fontWeight: 600 }}
            >
              {loadingMore ? t("news.loading") : t("news.loadMore")}
            </Button>
          )}
        </SectionBlock>
      </Stack>

      <NewsComposerDialog
        open={composerOpen}
        onClose={() => setComposerOpen(false)}
        isAdmin={isAdmin}
        onSaved={onCreated}
      />
    </PageContainer>
  );
};

export default NewsPage;
