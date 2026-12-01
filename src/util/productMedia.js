export const MAX_PRODUCT_MEDIA = 6;
export const MAX_PRODUCT_IMAGE_BYTES = 1_500_000;
export const MAX_PRODUCT_VIDEO_BYTES = 5_000_000;

export const PRODUCT_IMAGE_TYPES = [
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
];
export const PRODUCT_VIDEO_TYPES = [
    "video/mp4",
    "video/webm",
    "video/quicktime",
];

export const getProductMediaType = (mimeType) => {
    if (PRODUCT_IMAGE_TYPES.includes(mimeType)) return "IMAGE";
    if (PRODUCT_VIDEO_TYPES.includes(mimeType)) return "VIDEO";
    return "";
};

export const validateProductMediaFiles = (currentMedia, files) => {
    const remaining = MAX_PRODUCT_MEDIA - currentMedia.length;
    if (files.length > remaining) {
        return {
            key: "productForm.errors.maxMedia",
            params: { max: MAX_PRODUCT_MEDIA },
        };
    }

    const hasVideo = currentMedia.some((item) => item.mediaType === "VIDEO");
    for (const file of files) {
        const mediaType = getProductMediaType(file.type);
        if (!mediaType) {
            return { key: "productForm.errors.fileType", params: {} };
        }
        if (mediaType === "VIDEO" && hasVideo) {
            return { key: "productForm.errors.maxVideo", params: {} };
        }
        if (mediaType === "VIDEO" && files.filter((item) => getProductMediaType(item.type) === "VIDEO").length > 1) {
            return { key: "productForm.errors.maxVideo", params: {} };
        }
        const maxBytes = mediaType === "VIDEO"
            ? MAX_PRODUCT_VIDEO_BYTES
            : MAX_PRODUCT_IMAGE_BYTES;
        if (file.size > maxBytes) {
            return {
                key: mediaType === "VIDEO"
                    ? "productForm.errors.videoSize"
                    : "productForm.errors.imageSize",
                params: {},
            };
        }
    }
    return null;
};

export const readFileAsBase64 = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(`Failed to read file: ${file.name}`));
    reader.readAsDataURL(file);
});

export const getProductMediaSrc = (media) => media?.data || media?.link || "";
export const isProductVideo = (media) =>
    media?.mediaType === "VIDEO" || String(media?.data || "").startsWith("data:video/");
