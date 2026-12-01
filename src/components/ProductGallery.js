import React, { useEffect, useMemo, useState } from "react";
import {
    Box,
    Button,
    Dialog,
    DialogContent,
    DialogTitle,
    IconButton,
    Stack,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import { getProductMediaSrc, isProductVideo } from "../util/productMedia";

const ProductGallery = ({ media = [], title = "" }) => {
    const { t } = useTranslation();
    const firstImageIndex = useMemo(
        () => Math.max(0, media.findIndex((item) => !isProductVideo(item))),
        [media]
    );
    const [activeIndex, setActiveIndex] = useState(firstImageIndex);
    const [enlarged, setEnlarged] = useState(false);

    useEffect(() => {
        setActiveIndex((current) => (
            current < media.length ? current : firstImageIndex
        ));
    }, [media.length, firstImageIndex]);

    if (media.length === 0) return null;

    const activeMedia = media[activeIndex] || media[0];
    const activeSrc = getProductMediaSrc(activeMedia);
    const activeIsVideo = isProductVideo(activeMedia);
    const accessibleTitle = title || t("publink.products");

    const renderMedia = (item, src, enlargedView = false) => {
        if (isProductVideo(item)) {
            return (
                <Box
                    component="video"
                    src={src}
                    controls
                    playsInline
                    preload="metadata"
                    aria-label={t("publink.productVideo", { title: accessibleTitle })}
                    sx={{
                        width: "100%",
                        height: "100%",
                        maxHeight: enlargedView ? "70vh" : 420,
                        objectFit: "contain",
                        display: "block",
                        bgcolor: "#000",
                    }}
                />
            );
        }
        return (
            <Box
                component="img"
                src={src}
                alt={`${accessibleTitle} ${media.indexOf(item) + 1}`}
                sx={{
                    width: "100%",
                    height: "100%",
                    maxHeight: enlargedView ? "70vh" : 420,
                    objectFit: enlargedView ? "contain" : "cover",
                    display: "block",
                }}
            />
        );
    };

    return (
        <Stack spacing={1.25} sx={{ minWidth: 0 }}>
            <Box
                sx={{
                    position: "relative",
                    width: "100%",
                    aspectRatio: "4 / 3",
                    maxHeight: 420,
                    overflow: "hidden",
                    borderRadius: 2.5,
                    bgcolor: "background.default",
                    border: "1px solid",
                    borderColor: "divider",
                }}
            >
                {activeIsVideo ? (
                    renderMedia(activeMedia, activeSrc)
                ) : (
                    <Button
                        aria-label={t("publink.enlargeMedia")}
                        onClick={() => setEnlarged(true)}
                        sx={{
                            display: "block",
                            width: "100%",
                            height: "100%",
                            p: 0,
                            minWidth: 0,
                            borderRadius: 0,
                            cursor: "zoom-in",
                            "&:hover": { bgcolor: "transparent" },
                        }}
                    >
                        {renderMedia(activeMedia, activeSrc)}
                    </Button>
                )}
            </Box>

            {media.length > 1 && (
                <Stack
                    direction="row"
                    spacing={1}
                    sx={{
                        overflowX: "auto",
                        pb: 0.5,
                        flexWrap: "nowrap",
                        overscrollBehavior: "contain",
                        scrollbarWidth: "none",
                        "&::-webkit-scrollbar": { display: "none" },
                    }}
                >
                    {media.map((item, index) => {
                        const selected = index === activeIndex;
                        return (
                            <Button
                                key={index}
                                onClick={() => setActiveIndex(index)}
                                aria-label={t("publink.showMedia", { index: index + 1 })}
                                aria-pressed={selected}
                                sx={{
                                    p: 0,
                                    minWidth: 68,
                                    width: 68,
                                    height: 58,
                                    flexShrink: 0,
                                    overflow: "hidden",
                                    borderRadius: 1.5,
                                    border: "2px solid",
                                    borderColor: selected ? "primary.main" : "divider",
                                    opacity: selected ? 1 : 0.72,
                                    "&:hover": { opacity: 1 },
                                }}
                            >
                                {isProductVideo(item) ? (
                                    <Box
                                        component="video"
                                        src={getProductMediaSrc(item)}
                                        muted
                                        playsInline
                                        preload="metadata"
                                        aria-hidden="true"
                                        sx={{ width: "100%", height: "100%", objectFit: "cover" }}
                                    />
                                ) : (
                                    <Box
                                        component="img"
                                        src={getProductMediaSrc(item)}
                                        alt=""
                                        sx={{ width: "100%", height: "100%", objectFit: "cover" }}
                                    />
                                )}
                            </Button>
                        );
                    })}
                </Stack>
            )}

            <Dialog
                open={enlarged}
                onClose={() => setEnlarged(false)}
                maxWidth="md"
                fullWidth
            >
                <DialogTitle sx={{ pr: 7 }}>
                    {accessibleTitle}
                    <IconButton
                        aria-label={t("common.close")}
                        onClick={() => setEnlarged(false)}
                        sx={{ position: "absolute", top: 8, right: 8 }}
                    >
                        <Box component="span" aria-hidden="true">×</Box>
                    </IconButton>
                </DialogTitle>
                <DialogContent dividers sx={{ p: { xs: 1, sm: 2 } }}>
                    {renderMedia(activeMedia, activeSrc, true)}
                </DialogContent>
            </Dialog>
        </Stack>
    );
};

export default ProductGallery;
