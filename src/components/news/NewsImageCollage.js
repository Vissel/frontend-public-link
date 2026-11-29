import React, { useState } from "react";
import { Box, Dialog, IconButton, useMediaQuery } from "@mui/material";
import { useTranslation } from "react-i18next";
import { newsFileUrl } from "../../api/newsApi";
import { computeCollage } from "../../util/newsCollage";
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon } from "./NewsIcons";

/**
 * The 1..4 image collage of a post, laid out by computeCollage from the
 * natural dimensions news-app captured at upload: orientation decides the
 * grid, every cell reserves its aspect-ratio so the card never reflows while
 * pictures load, and the full-quality original is served with immutable
 * caching by the public image endpoint.
 *
 * Tap any cell to enlarge (the repo's QR rule generalised): the lightbox is
 * a Dialog sized from --vvh so the visible viewport is respected, shows the
 * original with object-fit contain, and carries prev/next controls — no
 * hover-only affordance anywhere on the path.
 */
const NewsImageCollage = ({ images, maxCellHeight }) => {
    const { t } = useTranslation();
    const [lightbox, setLightbox] = useState(null); // index or null
    const isCoarse = useMediaQuery("(pointer: coarse)");
    const layout = computeCollage(images || []);
    if (!layout) return null;

    const list = (images || []).filter(Boolean);

    const step = (delta) =>
        setLightbox((current) => (current + delta + list.length) % list.length);

    return (
        <>
            <Box
                sx={{
                    display: "grid",
                    gridTemplateColumns: layout.templateColumns,
                    gridTemplateRows: layout.templateRows,
                    gap: 1,
                    borderRadius: 2,
                    overflow: "hidden",
                }}
            >
                {list.map((image, index) => {
                    const cell = layout.cells[index] || {};
                    return (
                        <Box
                            key={image.uuid}
                            component="button"
                            type="button"
                            aria-label={t("news.viewImage", { index: index + 1 })}
                            onClick={(event) => {
                                event.stopPropagation();
                                setLightbox(index);
                            }}
                            sx={{
                                position: "relative",
                                display: "block",
                                padding: 0,
                                border: "none",
                                background: "transparent",
                                cursor: "zoom-in",
                                gridColumn: cell.gridColumn,
                                gridRow: cell.gridRow,
                                aspectRatio: cell.aspect,
                                minHeight: 0,
                                overflow: "hidden",
                                borderRadius: 1,
                                maxHeight: maxCellHeight,
                            }}
                        >
                            <Box
                                component="img"
                                src={newsFileUrl(image.url)}
                                alt={image.fileName || ""}
                                loading={index === 0 ? "eager" : "lazy"}
                                decoding="async"
                                sx={{
                                    position: "absolute",
                                    inset: 0,
                                    width: "100%",
                                    height: "100%",
                                    objectFit: "cover",
                                }}
                            />
                        </Box>
                    );
                })}
            </Box>

            {lightbox !== null && (
                <Dialog
                    open
                    onClose={() => setLightbox(null)}
                    fullScreen={isCoarse}
                    maxWidth="lg"
                    PaperProps={{
                        sx: {
                            bgcolor: "background.paper",
                            m: 1,
                            width: "100%",
                            maxHeight: "calc(var(--vvh, 100dvh) - 32px)",
                            overscrollBehavior: "contain",
                        },
                    }}
                >
                    <Box
                        sx={{
                            position: "relative",
                            display: "grid",
                            placeItems: "center",
                            p: 1,
                            minHeight: { xs: 280, md: 420 },
                        }}
                    >
                        <Box
                            component="img"
                            src={newsFileUrl(list[lightbox].url)}
                            alt={list[lightbox].fileName || ""}
                            decoding="async"
                            sx={{
                                maxWidth: "100%",
                                maxHeight: "calc(var(--vvh, 100dvh) - 140px)",
                                objectFit: "contain",
                                borderRadius: 1,
                            }}
                        />
                        <IconButton
                            aria-label={t("news.close")}
                            onClick={() => setLightbox(null)}
                            sx={{ position: "absolute", top: 8, right: 8, bgcolor: "rgba(255,255,255,0.8)" }}
                        >
                            <CloseIcon />
                        </IconButton>
                        {list.length > 1 && (
                            <>
                                <IconButton
                                    aria-label={t("news.prevImage")}
                                    onClick={() => step(-1)}
                                    sx={{
                                        position: "absolute",
                                        left: 8,
                                        top: "50%",
                                        transform: "translateY(-50%)",
                                        bgcolor: "rgba(255,255,255,0.8)",
                                        minWidth: 44,
                                        minHeight: 44,
                                    }}
                                >
                                    <ChevronLeftIcon />
                                </IconButton>
                                <IconButton
                                    aria-label={t("news.nextImage")}
                                    onClick={() => step(1)}
                                    sx={{
                                        position: "absolute",
                                        right: 8,
                                        top: "50%",
                                        transform: "translateY(-50%)",
                                        bgcolor: "rgba(255,255,255,0.8)",
                                        minWidth: 44,
                                        minHeight: 44,
                                    }}
                                >
                                    <ChevronRightIcon />
                                </IconButton>
                            </>
                        )}
                    </Box>
                </Dialog>
            )}
        </>
    );
};

export default NewsImageCollage;
