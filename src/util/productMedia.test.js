import {
    MAX_PRODUCT_IMAGE_BYTES,
    MAX_PRODUCT_MEDIA,
    MAX_PRODUCT_VIDEO_BYTES,
    getProductMediaType,
    validateProductMediaFiles,
} from "./productMedia";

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
