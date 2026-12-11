import React, { useState } from "react";
import { Box, Button, Card, Chip, Stack, Typography } from "@mui/material";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../AuthContext";
import CommentAvatar from "../comment/CommentAvatar";
import { formatCommentDateTime, getAuthorDisplayName } from "../../util/commentFormat";
import NewsMediaList from "./NewsMediaList";
import ShareButton from "./ShareButton";
import VoteBar from "./VoteBar";
import { ChatIcon } from "./NewsIcons";

// A body shorter than this fits inside the three-line clamp on every breakpoint,
// so offering "More" would expand nothing.
const CLAMP_HINT_CHARS = 220;

/**
 * One Reddit-style post card: author identity + age, title, clamped body, the
 * media set, and the action row (vote pill, comment pill with the live count
 * from comment-app, share pill).
 *
 * The whole card is the navigation affordance to the detail page; every action
 * inside stops propagation so a vote never becomes a page change.
 *
 * Feed cards start COLLAPSED and offer their own More/Less button. Collapsed
 * means a three-line body clamp and the image collage at feed size; videos and
 * files stay folded away, because a page of twenty posts must not mount five
 * players nobody asked for. Expanding affects only that card. The button stops
 * propagation, otherwise "More" would navigate away from the post it is meant
 * to reveal.
 *
 * A deleted post renders the tombstone the server reduced it to: the deletion
 * reason and the restore deadline, never the content.
 */
const mediaOf = (post) => {
    if (Array.isArray(post.media)) {
        return post.media;
    }
    // Older payloads only carried the image subset; treat it as IMAGE media so
    // the same renderer keeps working during a rolling deploy.
    return (post.images || []).map((image) => ({ ...image, kind: "IMAGE" }));
};

const NewsPostCard = ({ post, variant = "news", onPostChange }) => {
    const { t } = useTranslation();
    const { username } = useAuth();
    const navigate = useNavigate();
    const [expanded, setExpanded] = useState(false);

    const isGuideline = post.type === "GUIDELINE";
    const avatarUrl = `/comment/api/v1/public/avatar/${encodeURIComponent(post.authorUsername || "")}`;

    const openDetail = () => navigate(`/news/${post.uuid}`);

    if (post.deleted) {
        return (
            <Card variant="outlined" sx={{ borderRadius: 3, p: 2, opacity: 0.8 }}>
                <Stack spacing={0.5}>
                    <Typography variant="body2" color="text.secondary">
                        {t("news.deleted")}
                    </Typography>
                    {post.deletionReason ? (
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {post.deletionReason}
                        </Typography>
                    ) : null}
                    {post.restoreUntil ? (
                        <Typography variant="caption" color="text.secondary">
                            {t("news.restoreUntil", { when: formatCommentDateTime(post.restoreUntil) })}
                        </Typography>
                    ) : null}
                </Stack>
            </Card>
        );
    }

    const media = mediaOf(post);
    const nonImageMedia = media.filter((item) => item.kind !== "IMAGE");
    const longBody = (post.body || "").length > CLAMP_HINT_CHARS;
    // Images are always shown, so they never make a card expandable; only a long
    // body or a player/download still folded away does.
    const collapsible = variant === "feed" && (longBody || nonImageMedia.length > 0);
    const showFull = variant !== "feed" || expanded;
    const pendingForMe = post.pendingRequest && post.authorUsername === username;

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
                    <Stack direction="row" spacing={0.5} sx={{ ml: "auto", flexShrink: 0 }}>
                        {pendingForMe ? (
                            <Chip size="small" color="warning" label={t("news.actionRequired")} />
                        ) : null}
                        {isGuideline ? (
                            <Chip size="small" color="primary" label={t("news.pinned")} />
                        ) : null}
                    </Stack>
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
                            WebkitLineClamp: showFull ? "none" : 3,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                            whiteSpace: "pre-wrap",
                            wordBreak: "break-word",
                        }}
                    >
                        {post.body}
                    </Typography>
                )}

                <NewsMediaList
                    media={media}
                    collapsed={collapsible && !expanded}
                    maxCellHeight={variant === "feed" ? 420 : undefined}
                />

                {collapsible ? (
                    <Button
                        size="small"
                        onClick={(event) => {
                            event.stopPropagation();
                            setExpanded((value) => !value);
                        }}
                        aria-expanded={expanded}
                        sx={{ alignSelf: "flex-start", fontWeight: 600, minHeight: 36 }}
                    >
                        {expanded ? t("news.less") : t("news.more")}
                    </Button>
                ) : null}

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
