import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Pagination,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import { Link as RouterLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../AuthContext";
import PageContainer from "../components/PageContainer";
import SectionBlock from "../components/SectionBlock";
import NewsPostCard from "../components/news/NewsPostCard";
import NewsComposerDialog from "../components/news/NewsComposerDialog";
import NewsModerationPopup from "../components/news/NewsModerationPopup";
import { ADMIN_ROLES, NEWS_AUTHOR_ROLES } from "../util/roles";
import { fetchFeed, PAGE_SIZE } from "../api/newsApi";

/**
 * The public community feed (route /news): pinned guidelines on top, then the
 * numbered page of live NEWS posts sorted by New or Top.
 *
 * Paging is server-side at exactly 20 rows: the request carries the page
 * number, the response carries the totals, and the backend never sends more
 * than one page. The search box is deliberately CLIENT-side over the page that
 * is already on screen — the requirement is a quick JavaScript filter, not a
 * second query shape — so its helper text says exactly that instead of
 * implying it searches the whole archive.
 *
 * Reads and votes are permit-all, so anonymous visitors see and rate everything.
 * Authoring is not: the gateway requires WRITER or an admin role, so the
 * composer appears only for those accounts. A signed-in reader without it is
 * told why the button is missing rather than left to discover it from a 403.
 *
 * A signed-in poster also gets the moderation popup on arrival: any ask still
 * open against their posts is shown with its reason and deadline, which is the
 * in-app channel next to notification, chat and email.
 */
const NewsPage = () => {
  const { t } = useTranslation();
  const { isAuthenticated, hasAnyRole } = useAuth();
  const isAdmin = hasAnyRole(ADMIN_ROLES);
  const canPost = isAuthenticated && hasAnyRole(NEWS_AUTHOR_ROLES);

  const [sort, setSort] = useState("new");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [guidelines, setGuidelines] = useState([]);
  const [posts, setPosts] = useState([]);
  const [totalPages, setTotalPages] = useState(0);
  const [totalElements, setTotalElements] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await fetchFeed({ sort, page });
      setGuidelines(data?.guidelines || []);
      setPosts(data?.posts || []);
      setTotalPages(data?.totalPages || 0);
      setTotalElements(data?.totalElements || 0);
    } catch (e) {
      setError(t("news.errors.load"));
    } finally {
      setLoading(false);
    }
  }, [sort, page, t]);

  useEffect(() => {
    load();
  }, [load]);

  const changeSort = (value) => {
    if (value === sort) return;
    setSort(value);
    setPage(1);
  };

  // A brand-new post belongs on the first page of either ranking; reloading is
  // also what refreshes the totals the pagination reads.
  const onCreated = (created) => {
    if (created?.type === "GUIDELINE") {
      setGuidelines((prev) => [created, ...prev]);
      return;
    }
    if (page === 1) {
      load();
    } else {
      setPage(1);
    }
  };

  const reconcile = (updated) => {
    setPosts((prev) => prev.map((post) => (post.uuid === updated.uuid ? updated : post)));
  };

  const query = search.trim().toLowerCase();
  const visiblePosts = useMemo(() => {
    if (!query) return posts;
    return posts.filter((post) =>
      `${post.title || ""}\n${post.body || ""}`.toLowerCase().includes(query)
    );
  }, [posts, query]);

  return (
    <PageContainer maxWidth="md">
      <Stack spacing={3}>
        <SectionBlock
          title={t("news.title")}
          description={t("news.subtitle")}
          action={
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={1}
              sx={{ width: { xs: "100%", sm: "auto" } }}
            >
              {isAdmin ? (
                <Button component={RouterLink} to="/admin/news" variant="outlined">
                  {t("news.managePosts")}
                </Button>
              ) : null}
              {canPost ? (
                <Button variant="contained" onClick={() => setComposerOpen(true)}>
                  {t("news.create")}
                </Button>
              ) : null}
            </Stack>
          }
        >
          <Tabs
            value={sort}
            onChange={(event, value) => changeSort(value)}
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

          <TextField
            type="search"
            size="small"
            fullWidth
            label={t("news.searchLabel")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            helperText={t("news.searchHint", {
              page,
              pages: Math.max(totalPages, 1),
              total: totalElements,
            })}
            autoComplete="off"
            slotProps={{ htmlInput: { enterKeyHint: "search" } }}
          />

          {query ? (
            <Typography variant="body2" color="text.secondary">
              {t("news.searchCount", { shown: visiblePosts.length, total: posts.length })}
            </Typography>
          ) : null}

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
          ) : visiblePosts.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {t("news.searchEmpty", { query: search.trim() })}
            </Typography>
          ) : (
            <Stack spacing={1.5}>
              {visiblePosts.map((post) => (
                <NewsPostCard
                  key={post.uuid}
                  post={post}
                  variant="feed"
                  onPostChange={reconcile}
                />
              ))}
            </Stack>
          )}

          {totalPages > 1 ? (
            <Stack spacing={1} alignItems="center" sx={{ pt: 0.5 }}>
              <Pagination
                count={totalPages}
                page={Math.min(page, totalPages)}
                onChange={(event, value) => {
                  setPage(value);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                color="primary"
                shape="rounded"
                showFirstButton
                showLastButton
                siblingCount={0}
                boundaryCount={1}
              />
              <Typography variant="caption" color="text.secondary">
                {t("news.pageOf", { page, pages: totalPages, size: PAGE_SIZE })}
              </Typography>
            </Stack>
          ) : null}
        </SectionBlock>
      </Stack>

      <NewsComposerDialog
        open={composerOpen}
        onClose={() => setComposerOpen(false)}
        isAdmin={isAdmin}
        onSaved={onCreated}
      />

      <NewsModerationPopup />
    </PageContainer>
  );
};

export default NewsPage;
