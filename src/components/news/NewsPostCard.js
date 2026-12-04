import React from "react";
import { Box, Card, Chip, Stack, Typography } from "@mui/material";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import CommentAvatar from "../comment/CommentAvatar";
import { formatCommentDateTime, getAuthorDisplayName } from "../../util/commentFormat";
import NewsImageCollage from "./NewsImageCollage";
import ShareButton from "./ShareButton";
import VoteBar from "./VoteBar";
import { ChatIcon } from "./NewsIcons";

/**
 * One Reddit-style post card: author identity + age, title, clamped body,
 * the image collage, and the action row (vote pill, comment pill with the
 * live count from comment-app, share pill).
 *
 * The whole card is the navigation affordance to the detail page; every
 * action inside stops propagation so a vote never becomes a page change.
 * Guidelines render with the pinned band variant: no vote bar (rules are
 * not ranked) and an identifying chip.
 */
const NewsPostCard = ({ post, variant = "news", onPostChange }) => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const isGuideline = post.type === "GUIDELINE";
    const avatarUrl = `/comment/api/v1/public/avatar/${encodeURIComponent(post.authorUsername || "")}`;

    const openDetail = () => navigate(`/news/${post.uuid}`);

    if (post.deleted) {
        return (
            <Card variant="outlined" sx={{ borderRadius: 3, p: 2, opacity: 0.7 }}>
                <Typography variant="body2" color="text.secondary">
                    {t("news.deleted")}
                </Typography>
            </Card>
        );
    }

    return (
        <Card
            variant="outlined"
            onClick={openDetail}
            sx={{
                borderRadius: 3,
                p: { xs: 1.5, md: 2 },
                cursor: "pointer",
                boxShadow: "0 8px 24px rgba(15, 76, 129, 0.06)",
                transition: "border-color 0.15s ease",
                borderColor: isGuideline ? "primary.main" : "divider",
                "&:hover": { borderColor: "primary.light" },
            }}
        >
            <Stack spacing={1}>
                <Stack direction="row" spacing={1} alignItems="center">
                    <CommentAvatar
                        username={post.authorUsername}
                        displayName={post.authorDisplayName}
                        avatarUrl={avatarUrl}
                        size={36}
                    />
                    <Box sx={{ minWidth: 0 }}>
                        <Typography variant="subtitle2" noWrap>
                            {getAuthorDisplayName(post.authorDisplayName, post.authorUsername) || "\u2014"}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                            {formatCommentDateTime(post.createdAt)}
                            {post.editedAt ? ` · ${t("news.edited")}` : ""}
                        </Typography>
                    </Box>
                    {isGuideline && (
                        <Chip
                            size="small"
                            color="primary"
                            label={t("news.pinned")}
                            sx={{ ml: "auto", flexShrink: 0 }}
                        />
                    )}
                </Stack>

                <Typography variant="h5" sx={{ fontWeight: 700 }}>
                    {post.title}
                </Typography>

                {post.body && (
                    <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{
                            display: "-webkit-box",
                            WebkitLineClamp: variant === "feed" ? 3 : "none",
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                            whiteSpace: "pre-wrap",
                        }}
                    >
                        {post.body}
                    </Typography>
                )}

                <NewsImageCollage
                    images={post.images}
                    maxCellHeight={variant === "feed" ? 420 : undefined}
                />

                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                    {!isGuideline && <VoteBar post={post} onReconcile={onPostChange} />}
                    <Box
                        component="button"
                        type="button"
                        onClick={(event) => {
                            event.stopPropagation();
                            openDetail();
                        }}
                        sx={{
                            border: "none",
                            bg: "transparent",
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 0.75,
                            borderRadius: 999,
                            px: 1.5,
                            minHeight: 40,
                            color: "text.secondary",
                            fontSize: 14,
                            fontWeight: 600,
                        }}
                    >
                        <ChatIcon />
                        {t("news.comments", { count: post.commentCount ?? 0 })}
                    </Box>
                    <ShareButton post={post} />
                </Stack>
            </Stack>
        </Card>
    );
};

export default NewsPostCard;
