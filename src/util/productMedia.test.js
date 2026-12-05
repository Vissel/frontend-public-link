import {
    MAX_PRODUCT_IMAGE_BYTES,
    MAX_PRODUCT_MEDIA,
    MAX_PRODUCT_VIDEO_BYTES,
    getProductMediaSrc,
    getProductMediaType,
    isProductVideo,
    validateProductMediaFiles,
} from "./productMedia";
import config from "../api/config";

const file = (type, size) => ({ type, size });

describe("product media validation", () => {
    it("accepts an image at the 1.5 MB boundary", () => {
        expect(validateProductMediaFiles([], [
            file("image/png", MAX_PRODUCT_IMAGE_BYTES),
        ])).toBeNull();
    });

    it("rejects an image over 1.5 MB", () => {
        expect(validateProductMediaFiles([], [
            file("image/png", MAX_PRODUCT_IMAGE_BYTES + 1),
        ]).key).toBe("productForm.errors.imageSize");
    });

    it("accepts one video at the 5 MB boundary", () => {
        expect(validateProductMediaFiles([], [
            file("video/mp4", MAX_PRODUCT_VIDEO_BYTES),
        ])).toBeNull();
    });

    it("rejects a second video", () => {
        expect(validateProductMediaFiles([{ mediaType: "VIDEO" }], [
            file("video/webm", 1024),
        ]).key).toBe("productForm.errors.maxVideo");
        expect(validateProductMediaFiles([], [
            file("video/mp4", 1024),
            file("video/webm", 1024),
        ]).key).toBe("productForm.errors.maxVideo");
    });

    it("keeps the six-attachment total limit", () => {
        const current = Array.from({ length: MAX_PRODUCT_MEDIA - 1 }, () => ({ mediaType: "IMAGE" }));
        expect(validateProductMediaFiles(current, [
            file("image/jpeg", 1024),
            file("image/webp", 1024),
        ]).key).toBe("productForm.errors.maxMedia");
    });

    it("rejects unsupported media", () => {
        expect(validateProductMediaFiles([], [
            file("application/pdf", 1024),
        ]).key).toBe("productForm.errors.fileType");
        expect(getProductMediaType("image/gif")).toBe("IMAGE");
    });
});

describe("product media reads", () => {
    const base = config.baseURL;

    it("prefers the media URL over the inline bytes", () => {
        expect(getProductMediaSrc({
            url: "/publiclink/api/v1/publish/product-media/abc",
            data: "data:image/png;base64,AAA=",
        })).toBe(`${base}/publiclink/api/v1/publish/product-media/abc`);
    });

    it("falls back to inline bytes, then to the legacy link", () => {
        expect(getProductMediaSrc({ data: "data:image/png;base64,AAA=" }))
            .toBe("data:image/png;base64,AAA=");
        expect(getProductMediaSrc({ link: "https://cdn/x.png" })).toBe("https://cdn/x.png");
        expect(getProductMediaSrc(undefined)).toBe("");
    });

    it("leaves an already absolute URL alone", () => {
        expect(getProductMediaSrc({ url: "https://host/media/abc" }))
            .toBe("https://host/media/abc");
    });

    it("spots a video from its type, or from the bytes when the type is missing", () => {
        expect(isProductVideo({ url: "/m/1", mediaType: "VIDEO" })).toBe(true);
        expect(isProductVideo({ data: "data:video/mp4;base64,AAA=" })).toBe(true);
        expect(isProductVideo({ url: "/m/1", mediaType: "IMAGE" })).toBe(false);
        expect(isProductVideo(undefined)).toBe(false);
    });
});
