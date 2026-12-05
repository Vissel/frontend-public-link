import { pubApi } from "./index";
import { getProductMediaType, isProductVideo } from "../util/productMedia";

/**
 * Product media upload API.
 *
 * This is the write half of moving product images and videos out of the JSON
 * body of a product save. A file used to travel as a base64 string inside
 * `images` / `listPicProMap`, which made a 5 MB video a ~7 MB JSON payload and
 * put those bytes into every read of the sale page afterwards. Now the bytes go
 * to `POST /api/v1/product-media/uploads` once, and the product payload only
 * carries the returned reference.
 *
 * The endpoint is authenticated (it lives outside the gateway's permit-all
 * `/api/v1/publish/**`), so it goes through `pubApi`, whose interceptor attaches
 * the Bearer token and the `X-User-ID` the server checks the `requestUuid`
 * against. Sending FormData is what makes the interceptor drop its JSON
 * Content-Type so the browser writes the multipart boundary.
 */

const UPLOAD_PATH = "/api/v1/product-media/uploads";

/**
 * A multipart read of a video is slower than the 30 s JSON default, and an
 * aborted upload would leave the seller retrying from scratch on a phone
 * connection. Generous, but bounded, so a stalled tunnel fails visibly.
 */
const UPLOAD_TIMEOUT_MS = 120000;

/**
 * Files already stored, keyed by object identity. A failed save retried by
 * pressing the same button must not write the same bytes a second time and
 * leave an orphan asset behind, and the File object is the only stable identity
 * a browser gives us for one picked file.
 */
const uploadedFiles = new WeakMap();

/**
 * Uploads one file and returns the reference the product save must echo back.
 * Resolves to the cached result when this exact File was uploaded before.
 */
export const uploadProductMedia = async (file, requestUuid) => {
    if (!file) return null;
    const cached = uploadedFiles.get(file);
    if (cached) return cached;

    const body = new FormData();
    body.append("file", file, file.name || "media");

    const response = await pubApi.post(UPLOAD_PATH, body, {
        params: { requestUuid },
        timeout: UPLOAD_TIMEOUT_MS,
    });
    const data = response.data || {};
    const asset = {
        attachmentId: data.assetId,
        mediaType: data.mediaType || getProductMediaType(file.type) || "IMAGE",
        mimeType: data.mimeType || file.type || "",
        sizeBytes: data.sizeBytes,
        url: data.url || "",
    };
    uploadedFiles.set(file, asset);
    return asset;
};

/** Forget the upload cache (a gallery reset must let a re-picked file upload again). */
export const forgetProductMediaUpload = (file) => {
    if (file) uploadedFiles.delete(file);
};

/** A File, a data-URI string or an editor item, told apart by the one caller loop. */
const asMediaItem = (item) => {
    if (typeof item === "string") return { data: item };
    if (typeof File !== "undefined" && item instanceof File) return { file: item };
    return item || {};
};

/**
 * The type an item declares, from whichever half of it the client actually has.
 * A video must never be labelled IMAGE: the server would reject the mismatched
 * MIME type, and the gallery would lose the entry.
 */
const declaredType = (item) => {
    if (item.mediaType) return item.mediaType;
    if (item.file) return getProductMediaType(item.file.type);
    if (item.data) return isProductVideo(item) ? "VIDEO" : "IMAGE";
    return "";
};

const payloadItem = (item, attachmentId, asset, includeTitle) => {
    const payload = {};
    if (includeTitle && item.title) payload.title = item.title;
    if (attachmentId) {
        payload.attachmentId = attachmentId;
    } else {
        payload.data = item.data;
    }
    payload.mediaType = declaredType(item) || (asset && asset.mediaType) || "";
    return payload;
};

/**
 * Turns an editor gallery into the `media` array a product save expects,
 * uploading whatever is not on the server yet.
 *
 * Order is the seller's gallery order and is preserved: the output is built by
 * mapping the input, and the uploads run in parallel under `Promise.all`.
 * Media that already has an `attachmentId` (a row the backfill moved to disk) is
 * passed straight through, so editing a product neither re-uploads nor re-inlines
 * it. Only media with no reference and no file is sent as inline base64, which is
 * the legacy row the client received and did not touch.
 *
 * @param items   editor items: `{file}`, `{attachmentId}` or `{data}`
 * @param requestUuid the request the uploads are stamped with (ownership check)
 * @param options `includeTitle` keeps `title`, which the product update endpoint
 *                reads and the create endpoint has no field for
 */
export const buildProductMediaPayload = (items = [], requestUuid, options = {}) =>
    Promise.all(items.map(async (raw) => {
        const item = asMediaItem(raw);
        let asset = null;
        let attachmentId = item.attachmentId || "";
        if (!attachmentId && item.file) {
            asset = await uploadProductMedia(item.file, requestUuid);
            attachmentId = asset ? asset.attachmentId : "";
        }
        return payloadItem(item, attachmentId, asset, Boolean(options.includeTitle));
    }));
