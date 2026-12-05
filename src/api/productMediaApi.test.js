import { pubApi } from "./index";
import { buildProductMediaPayload, uploadProductMedia } from "./productMediaApi";

jest.mock("./index", () => ({
    pubApi: { post: jest.fn() },
}));

const uploaded = (assetId, mediaType = "IMAGE") => ({
    data: { assetId, mediaType, mimeType: "image/png", sizeBytes: 10, url: `/u/${assetId}` },
});

const pngFile = (name = "a.png") => new File([new Uint8Array([1])], name, { type: "image/png" });
const mp4File = (name = "v.mp4") => new File([new Uint8Array([2])], name, { type: "video/mp4" });

beforeEach(() => {
    pubApi.post.mockReset();
});

describe("uploadProductMedia", () => {
    it("posts one file as multipart against the request", async () => {
        pubApi.post.mockResolvedValue(uploaded("asset-1"));
        const file = pngFile();

        const asset = await uploadProductMedia(file, "req-1");

        expect(asset).toMatchObject({ attachmentId: "asset-1", mediaType: "IMAGE", url: "/u/asset-1" });
        const [url, body, config] = pubApi.post.mock.calls[0];
        expect(url).toBe("/api/v1/product-media/uploads");
        expect(body).toBeInstanceOf(FormData);
        expect(config.params).toEqual({ requestUuid: "req-1" });
    });

    it("uploads the same file only once, so a retry cannot orphan a second copy", async () => {
        pubApi.post.mockResolvedValue(uploaded("asset-1"));
        const file = pngFile();

        await uploadProductMedia(file, "req-1");
        const again = await uploadProductMedia(file, "req-1");

        expect(again.attachmentId).toBe("asset-1");
        expect(pubApi.post).toHaveBeenCalledTimes(1);
    });

    it("uploads a different file even when the names match", async () => {
        pubApi.post.mockResolvedValue(uploaded("asset-2"));
        await uploadProductMedia(pngFile("a.png"), "req-1");
        await uploadProductMedia(pngFile("a.png"), "req-1");

        expect(pubApi.post).toHaveBeenCalledTimes(2);
    });

    it("sends nothing when there is no file", async () => {
        await expect(uploadProductMedia(null, "req-1")).resolves.toBeNull();
        expect(pubApi.post).not.toHaveBeenCalled();
    });
});

describe("buildProductMediaPayload", () => {
    it("keeps the gallery order while uploading in parallel", async () => {
        pubApi.post.mockImplementation(async (_url, body) => {
            const file = body.get("file");
            return uploaded(`asset-${file.name}`);
        });

        const payload = await buildProductMediaPayload(
            [{ file: pngFile("one.png"), mediaType: "IMAGE" }, { file: mp4File("two.mp4"), mediaType: "VIDEO" }],
            "req-1"
        );

        expect(payload).toEqual([
            { attachmentId: "asset-one.png", mediaType: "IMAGE" },
            { attachmentId: "asset-two.mp4", mediaType: "VIDEO" },
        ]);
    });

    it("re-references disk media without touching its bytes", async () => {
        const payload = await buildProductMediaPayload(
            [{ attachmentId: "asset-9", mediaType: "IMAGE", url: "/u/asset-9" }],
            "req-1"
        );

        expect(payload).toEqual([{ attachmentId: "asset-9", mediaType: "IMAGE" }]);
        expect(pubApi.post).not.toHaveBeenCalled();
    });

    it("passes a legacy inline row through untouched", async () => {
        const payload = await buildProductMediaPayload(
            [{ data: "data:image/png;base64,AAA=", mediaType: "IMAGE" }],
            "req-1"
        );

        expect(payload).toEqual([{ data: "data:image/png;base64,AAA=", mediaType: "IMAGE" }]);
        expect(pubApi.post).not.toHaveBeenCalled();
    });

    it("takes a bare File and a data-URI string as well as editor items", async () => {
        pubApi.post.mockResolvedValue(uploaded("asset-3", "IMAGE"));

        const payload = await buildProductMediaPayload(
            [pngFile("shot.png"), "data:image/png;base64,AAA="],
            "req-1"
        );

        expect(payload).toEqual([
            { attachmentId: "asset-3", mediaType: "IMAGE" },
            { data: "data:image/png;base64,AAA=", mediaType: "IMAGE" },
        ]);
    });

    it("adds titles only for the endpoint that reads them", async () => {
        pubApi.post.mockResolvedValue(uploaded("asset-4", "VIDEO"));
        const items = [{ file: mp4File(), title: "product-video", mediaType: "VIDEO" }];

        const withTitles = await buildProductMediaPayload(items, "req-1", { includeTitle: true });
        const withoutTitles = await buildProductMediaPayload(
            [{ file: mp4File("other.mp4"), title: "product-video", mediaType: "VIDEO" }],
            "req-1"
        );

        expect(withTitles[0]).toEqual({
            title: "product-video",
            attachmentId: "asset-4",
            mediaType: "VIDEO",
        });
        expect(withoutTitles[0].title).toBeUndefined();
    });

    it("resolves an empty gallery to nothing", async () => {
        await expect(buildProductMediaPayload([], "req-1")).resolves.toEqual([]);
        await expect(buildProductMediaPayload(undefined, "req-1")).resolves.toEqual([]);
    });

    it("lets one failed upload fail the whole payload rather than dropping the file", async () => {
        pubApi.post.mockRejectedValue(new Error("network"));

        await expect(
            buildProductMediaPayload([{ file: pngFile(), mediaType: "IMAGE" }], "req-1")
        ).rejects.toThrow("network");
    });
});
