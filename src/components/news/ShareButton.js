import React, { useState } from "react";
import { Box, IconButton, Snackbar } from "@mui/material";
import { useTranslation } from "react-i18next";
import { copyText } from "../../util/clipboard";
import { postShareUrl, sharePost } from "../../api/newsApi";
import { ShareIcon } from "./NewsIcons";

/**
 * Share pill: copies the post's permanent link and counts the click.
 *
 * The Clipboard API with the legacy execCommand fallback (the repo's shared
 * helper) is used rather than Web Share: QA serves over plain http, where
 * the browser refuses share sheets from a non-secure context anyway. After
 * the copy lands, one fire-and-forget POST bumps the server counter — a
 * failed count never bothers the visitor, the link is already copied.
 */
const ShareButton = ({ post, onShareCounted }) => {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [count, setCount] = useState(post.shareCount ?? 0);

    const share = (event) => {
        event.stopPropagation();
        copyText(postShareUrl(post.uuid), () => setOpen(true));
        sharePost(post.uuid)
            .then(({ data }) => {
                if (typeof data?.shareCount === "number") {
                    setCount(data.shareCount);
                    if (onShareCounted) onShareCounted(data.shareCount);
                }
            })
            .catch(() => {
                /* the copy already succeeded; a lost counter is decoration */
            });
    };

    return (
        <Box sx={{ display: "inline-flex", alignItems: "center" }}>
            <IconButton
                size="medium"
                onClick={share}
                aria-label={t("news.share")}
                sx={{ color: "text.secondary" }}
            >
                <ShareIcon />
            </IconButton>
            {count > 0 && (
                <Box component="span" sx={{ fontSize: 13, fontWeight: 600, color: "text.secondary", pr: 1 }}>
                    {count}
                </Box>
            )}
            <Snackbar
                open={open}
                autoHideDuration={2000}
                onClose={() => setOpen(false)}
                message={t("news.copied")}
                anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
            />
        </Box>
    );
};

export default ShareButton;
