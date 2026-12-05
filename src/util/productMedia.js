import config from "../api/config";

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

/**
 * Absolute URL of a server-supplied media path (`/publiclink/api/v1/publish/
 * product-media/{uuid}`). Joined onto the gateway base rather than used as-is,
 * because the app is not always served from the same origin that answers that
 * path - the same rule the news and comment image reads follow. An already
 * absolute value is passed through.
 */
export const getProductMediaUrl = (url) => {
    if (!url) return "";
    return /^(https?:)?\/\//i.test(url) ? url : `${config.baseURL}${url}`;
};

/**
 * What to point an `img`/`video` element at, cheapest first: the media URL of a
 * row whose bytes live on disk, then the inline base64 of a row that does not
 * (pre-migration data, or a page that was read without `mediaMode=reference`),
 * then the legacy `link` column. A URL is what keeps a multi-megabyte gallery out
 * of both the JSON and the DOM.
 */
export const getProductMediaSrc = (media) =>
    getProductMediaUrl(media?.url) || media?.data || media?.link || "";

export const isProductVideo = (media) =>
    media?.mediaType === "VIDEO" || String(media?.data || "").startsWith("data:video/");
