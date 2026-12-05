import React, { useEffect, useState } from "react";
import {
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Stack,
    Typography,
} from "@mui/material";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../AuthContext";
import { fetchMyModerationRequests } from "../../api/newsApi";
import { formatCommentDateTime } from "../../util/commentFormat";

/**
 * The poster's popup on the news page: every moderation ask still open against
 * their posts, with its reason and deadline.
 *
 * It fetches on mount rather than polling, so it appears on each arrival at
 * /news — the requirement is "a pop-up when they access the news page", not a
 * live toast. The ask is delivered in parallel by notification, chat and email
 * (publiclink-app's delivery layer); this popup is the fourth channel and the
 * only one that puts the post one click away.
 *
 * A failed read is silent on purpose: the popup is an extra channel, and a
 * server hiccup must not put an error banner on top of the feed.
 */
const NewsModerationPopup = () => {
    const { t } = useTranslation();
    const { isAuthenticated } = useAuth();
    const navigate = useNavigate();

    const [items, setItems] = useState([]);
    const [open, setOpen] = useState(false);

    useEffect(() => {
        if (!isAuthenticated) {
            return undefined;
        }
        let cancelled = false;
        fetchMyModerationRequests()
            .then(({ data }) => {
                if (cancelled) return;
                const pending = (data?.items || []).filter(Boolean);
                setItems(pending);
                setOpen(pending.length > 0);
            })
            .catch(() => {
                /* the other three delivery channels still carried the ask */
            });
        return () => {
            cancelled = true;
        };
    }, [isAuthenticated]);

    if (!open || items.length === 0) {
        return null;
    }

    const openPost = (uuid) => {
        setOpen(false);
        navigate(`/news/${uuid}`);
    };

    return (
        <Dialog
            open
            onClose={() => setOpen(false)}
            maxWidth="sm"
            fullWidth
            PaperProps={{ sx: { borderRadius: 3 } }}
        >
            <DialogTitle>{t("news.popup.title")}</DialogTitle>
            <DialogContent>
                <Stack spacing={1.5}>
                    {items.map((item) => (
                        <Box
                            key={item.uuid}
                            sx={{
                                border: "1px solid",
                                borderColor: "divider",
                                borderRadius: 2,
                                p: 1.5,
                            }}
                        >
                            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                                {item.postTitle || "\u2014"}
                            </Typography>
                            <Typography variant="body2" color="text.secondary">
                                {t("news.popup.ask", {
                                    action:
                                        item.action === "DELETE"
                                            ? t("news.popup.actionDelete")
                                            : t("news.popup.actionEdit"),
                                    deadline: formatCommentDateTime(item.deadlineAt),
                                })}
                            </Typography>
                            {item.reason ? (
                                <Typography variant="body2" sx={{ mt: 0.5 }}>
                                    {item.reason}
                                </Typography>
                            ) : null}
                            <Button
                                size="small"
                                variant="outlined"
                                onClick={() => openPost(item.postUuid)}
                                sx={{ mt: 1, fontWeight: 600 }}
                            >
                                {t("news.popup.open")}
                            </Button>
                        </Box>
                    ))}
                </Stack>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={() => setOpen(false)}>{t("news.popup.later")}</Button>
            </DialogActions>
        </Dialog>
    );
};

export default NewsModerationPopup;
