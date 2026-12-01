import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    Box,
    Button,
    Grid,
    IconButton,
    Stack,
    Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import {
    MAX_PRODUCT_MEDIA,
    PRODUCT_IMAGE_TYPES,
    PRODUCT_VIDEO_TYPES,
    getProductMediaSrc,
    getProductMediaType,
    isProductVideo,
    validateProductMediaFiles,
} from "../util/productMedia";

const ProductMediaEditor = ({ value = [], onChange }) => {
    const { t } = useTranslation();
    const [error, setError] = useState("");
    const imageInputRef = useRef(null);
    const videoInputRef = useRef(null);

    const previews = useMemo(
        () => value.map((item) => item.file ? URL.createObjectURL(item.file) : getProductMediaSrc(item)),
        [value]
    );

    useEffect(() => () => {
        previews.forEach((src, index) => {
            if (value[index]?.file) URL.revokeObjectURL(src);
        });
    }, [previews, value]);

    const addFiles = (event) => {
        const files = Array.from(event.target.files || []);
        const validationError = validateProductMediaFiles(value, files);
        setError(validationError ? t(validationError.key, validationError.params) : "");
        if (!validationError) {
            onChange([
                ...value,
                ...files.map((file) => ({
                    file,
                    mediaType: getProductMediaType(file.type),
                })),
            ]);
        }
        event.target.value = "";
    };

    const removeMedia = (index) => {
        setError("");
        onChange(value.filter((_, itemIndex) => itemIndex !== index));
    };

    const videoExists = value.some((item) => item.mediaType === "VIDEO" || isProductVideo(item));
    const canAdd = value.length < MAX_PRODUCT_MEDIA;

    return (
        <Stack spacing={1.5}>
            <Typography variant="subtitle2">
                {t("productForm.mediaTitle")} ({value.length}/{MAX_PRODUCT_MEDIA})
            </Typography>
            <Typography variant="body2" color="text.secondary">
                {t("productForm.mediaNote")}
            </Typography>
            {error && (
                <Typography variant="caption" color="error" role="alert">
                    {error}
                </Typography>
            )}
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {canAdd && (
                    <Button
                        component="label"
                        variant="outlined"
                        size="small"
                        sx={{ alignSelf: "flex-start" }}
                    >
                        {t("productForm.addImages")}
                        <Box
                            ref={imageInputRef}
                            component="input"
                            hidden
                            type="file"
                            multiple
                            accept={PRODUCT_IMAGE_TYPES.join(",")}
                            onChange={addFiles}
                        />
                    </Button>
                )}
                {canAdd && !videoExists && (
                    <Button
                        component="label"
                        variant="outlined"
                        size="small"
                        sx={{ alignSelf: "flex-start" }}
                    >
                        {t("productForm.addVideo")}
                        <Box
                            ref={videoInputRef}
                            component="input"
                            hidden
                            type="file"
                            accept={PRODUCT_VIDEO_TYPES.join(",")}
                            onChange={addFiles}
                        />
                    </Button>
                )}
            </Stack>

            {value.length > 0 && (
                <Grid container spacing={1}>
                    {value.map((item, index) => {
                        const src = previews[index];
                        const video = item.mediaType === "VIDEO" || isProductVideo(item);
                        return (
                            <Grid key={`${item.mediaType || "IMAGE"}-${index}`} size={{ xs: 6, sm: 4, md: 3 }}>
                                <Box sx={{ position: "relative" }}>
                                    <Box
                                        component={video ? "video" : "img"}
                                        src={src}
                                        alt={video ? t("productForm.videoPreview", { index: index + 1 }) : t("productForm.imagePreview", { index: index + 1 })}
                                        {...(video ? {
                                            controls: true,
                                            muted: true,
                                            playsInline: true,
                                            preload: "metadata",
                                        } : {})}
                                        sx={{
                                            width: "100%",
                                            aspectRatio: "1 / 1",
                                            objectFit: "cover",
                                            borderRadius: 2,
                                            display: "block",
                                            border: "1px solid",
                                            borderColor: "divider",
                                            bgcolor: "background.default",
                                        }}
                                    />
                                    <IconButton
                                        size="small"
                                        aria-label={t("productForm.removeMedia")}
                                        onClick={() => removeMedia(index)}
                                        sx={{
                                            position: "absolute",
                                            top: 4,
                                            right: 4,
                                            minWidth: { xs: 44, sm: 32 },
                                            minHeight: { xs: 44, sm: 32 },
                                            bgcolor: "rgba(255,255,255,0.9)",
                                            color: "error.main",
                                            "&:hover": { bgcolor: "rgba(255,255,255,0.98)" },
                                        }}
                                    >
                                        <Box component="span" aria-hidden="true">×</Box>
                                    </IconButton>
                                </Box>
                            </Grid>
                        );
                    })}
                </Grid>
            )}
        </Stack>
    );
};

export default ProductMediaEditor;
