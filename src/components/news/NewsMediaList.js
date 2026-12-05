import React from "react";
import { Box, Chip, Link, Stack, Typography } from "@mui/material";
import { useTranslation } from "react-i18next";
import { newsFileUrl } from "../../api/newsApi";
import { formatChatBytes } from "../../util/useChatAttachmentDraft";
import NewsImageCollage from "./NewsImageCollage";
import { FileIcon } from "./NewsIcons";

/**
 * Every attachment of a post, split by kind: images keep the collage, videos get
 * a native player with the platform controls, and files become a download row.
 *
 * The collapsed mode exists for the feed: it renders ONE thumbnail plus a count
 * per kind instead of the whole set, which is what keeps a page of twenty posts
 * cheap. The card's own More button switches a single card to the full list —
 * the workload is reduced without hiding anything.
 *
 * Every interactive element stops propagation, because the whole card navigates
 * to the detail page: playing a video must not leave the feed.
 */
const NewsMediaList = ({ media, collapsed = false, maxCellHeight }) => {
    const { t } = useTranslation();
    const list = (media || []).filter(Boolean);
    if (list.length === 0) {
        return null;
    }

    const images = list.filter((item) => item.kind === "IMAGE");
    const videos = list.filter((item) => item.kind === "VIDEO");
    const files = list.filter((item) => item.kind !== "IMAGE" && item.kind !== "VIDEO");

    if (collapsed) {
        const first = images[0] || null;
        const hidden = list.length - (first ? 1 : 0);
        return (
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                {first ? (
                    <Box
                        component="img"
                        src={newsFileUrl(first.url)}
                        alt={first.fileName || ""}
                        loading="lazy"
                        decoding="async"
                        sx={{
                            width: 96,
                            height: 96,
                            objectFit: "cover",
                            borderRadius: 1.5,
                            border: "1px solid",
                            borderColor: "divider",
                            flexShrink: 0,
                        }}
                    />
                ) : null}
                {images.length > 0 ? (
                    <Chip
                        size="small"
                        variant="outlined"
                        label={t("news.mediaImages", { count: images.length })}
                    />
                ) : null}
                {videos.length > 0 ? (
                    <Chip
                        size="small"
                        variant="outlined"
                        label={t("news.mediaVideos", { count: videos.length })}
                    />
                ) : null}
                {files.length > 0 ? (
                    <Chip
                        size="small"
                        variant="outlined"
                        label={t("news.mediaFiles", { count: files.length })}
                    />
                ) : null}
                {hidden > 0 ? (
                    <Typography variant="caption" color="text.secondary">
                        {t("news.mediaMore", { count: hidden })}
                    </Typography>
                ) : null}
            </Stack>
        );
    }

    return (
        <Stack spacing={1}>
            <NewsImageCollage images={images} maxCellHeight={maxCellHeight} />

            {videos.map((video) => (
                <Box
                    key={video.uuid}
                    sx={{ borderRadius: 2, overflow: "hidden", bgcolor: "black", lineHeight: 0 }}
                >
                    <Box
                        component="video"
                        src={newsFileUrl(video.url)}
                        aria-label={video.fileName || t("news.mediaVideo")}
                        controls
                        playsInline
                        preload="metadata"
                        onClick={(event) => event.stopPropagation()}
                        sx={{
                            display: "block",
                            width: "100%",
                            maxHeight: maxCellHeight || { xs: 260, md: 420 },
                            bgcolor: "black",
                        }}
                    />
                </Box>
            ))}

            {files.map((file) => (
                <Link
                    key={file.uuid}
                    href={newsFileUrl(file.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    download={file.fileName || undefined}
                    underline="hover"
                    onClick={(event) => event.stopPropagation()}
                    sx={{
                        display: "flex",
                        alignItems: "center",
                        gap: 1,
                        px: 1.25,
                        py: 1,
                        border: "1px solid",
                        borderColor: "divider",
                        borderRadius: 1.5,
                        minHeight: 44,
                        color: "text.primary",
                    }}
                >
                    <FileIcon fontSize="small" color="action" />
                    <Box component="span" sx={{ minWidth: 0, wordBreak: "break-all", fontSize: "0.85rem" }}>
                        {file.fileName || t("news.mediaFile")}
                    </Box>
                    {file.sizeBytes ? (
                        <Typography variant="caption" color="text.secondary" sx={{ ml: "auto", flexShrink: 0 }}>
                            {formatChatBytes(file.sizeBytes)}
                        </Typography>
                    ) : null}
                </Link>
            ))}
        </Stack>
    );
};

export default NewsMediaList;
