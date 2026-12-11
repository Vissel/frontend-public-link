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
 * The collapsed mode is the feed. It renders the FULL image collage — the
 * pictures are the post, so a single thumbnail with a count chip would hide the
 * thing the reader scrolled for — and keeps only videos and files behind the
 * card's More button, because a mounted player costs far more than an `<img>`.
 * The chips say exactly what is waiting, so nothing is hidden silently.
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
        const hidden = videos.length + files.length;
        return (
            <Stack spacing={1}>
                {images.length > 0 ? (
                    <NewsImageCollage images={images} maxCellHeight={maxCellHeight} />
                ) : null}
                {hidden > 0 ? (
                    <Stack
                        direction="row"
                        spacing={1}
                        alignItems="center"
                        flexWrap="wrap"
                        useFlexGap
                    >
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
                    </Stack>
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
