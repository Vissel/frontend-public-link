import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "../i18n";
import { pubApi } from "../api";
import ProductEditDialog from "./ProductEditDialog";

jest.mock("../api", () => ({
    pubApi: { post: jest.fn() },
}));

jest.mock("../hooks/useDelayedClose", () => () => ({
    schedule: jest.fn(),
    cancel: jest.fn(),
}));

const product = {
    productId: 7,
    productName: "Cha bo Hue",
    description: "Old description",
    price: 1000,
    amount: 10,
    total_amount: 10,
    unit: "VND",
    listPicProMap: [{
        data: "data:image/png;base64,AAA",
        title: "product-image",
        mediaType: "IMAGE",
    }],
};

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    jest.clearAllMocks();
    pubApi.post.mockImplementation((url) => Promise.resolve({
        data: url.includes("product-media/uploads")
            ? { assetId: "asset-new", mediaType: "VIDEO", url: "/m/asset-new" }
            : {},
    }));
    global.URL.createObjectURL = jest.fn(() => "blob:product-media");
    global.URL.revokeObjectURL = jest.fn();
});

/** The product-update call, which is no longer the first one a new file makes. */
const updatePayload = () => {
    const call = pubApi.post.mock.calls
        .find(([url]) => url === "/api/v1/seller/product/update");
    return call && call[1];
};

it("saves the edited description without replacing unchanged media", async () => {
    render(
        <ProductEditDialog
            product={product}
            token="token"
            requestUuid="req-1"
            onClose={jest.fn()}
            onSaved={jest.fn().mockResolvedValue(undefined)}
        />
    );

    fireEvent.change(screen.getByLabelText("Description"), {
        target: { value: "New description" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
        "/api/v1/seller/product/update",
        expect.objectContaining({ description: "New description" })
    ));
    expect(updatePayload()).not.toHaveProperty("listPicProMap");
    // Nothing new was picked, so no bytes moved.
    expect(pubApi.post.mock.calls.map(([url]) => url)).not
        .toContain("/api/v1/product-media/uploads");
});

it("sends the stock field as the sellable total, not the sold quantity", async () => {
    render(
        <ProductEditDialog
            product={product}
            token="token"
            requestUuid="req-1"
            onClose={jest.fn()}
            onSaved={jest.fn().mockResolvedValue(undefined)}
        />
    );

    fireEvent.change(screen.getByLabelText("Total Available"), {
        target: { value: "25" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => expect(pubApi.post).toHaveBeenCalled());
    const payload = updatePayload();
    // amount is the sold quantity and must come back unchanged; the seller
    // edited the total they can sell.
    expect(payload.amount).toBe(10);
    expect(payload.totalAmount).toBe(25);
});

it("uploads one video and saves it by reference, keeping the untouched picture", async () => {
    render(
        <ProductEditDialog
            product={product}
            token="token"
            requestUuid="req-1"
            onClose={jest.fn()}
            onSaved={jest.fn().mockResolvedValue(undefined)}
        />
    );

    const videoInput = screen.getByLabelText("Add one video");
    fireEvent.change(videoInput, {
        target: {
            files: [new File(["video"], "clip.mp4", { type: "video/mp4" })],
        },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => expect(pubApi.post).toHaveBeenCalled());
    const payload = updatePayload();
    expect(payload.description).toBe("Old description");
    expect(payload.listPicProMap).toHaveLength(2);
    // The new file went up on its own and comes back as a reference; the
    // existing picture keeps travelling as the inline bytes the page read.
    expect(payload.listPicProMap[1]).toEqual({
        title: "product-video",
        attachmentId: "asset-new",
        mediaType: "VIDEO",
    });
    expect(payload.listPicProMap[0]).toEqual({
        title: "product-image",
        data: "data:image/png;base64,AAA",
        mediaType: "IMAGE",
    });
    const upload = pubApi.post.mock.calls
        .find(([url]) => url === "/api/v1/product-media/uploads");
    expect(upload[1]).toBeInstanceOf(FormData);
    expect(upload[2].params).toEqual({ requestUuid: "req-1" });
});

it("leaves an untouched on-disk gallery out of the save instead of re-uploading it", async () => {
    const onDisk = {
        ...product,
        listPicProMap: [{
            attachmentId: "asset-9",
            url: "/publiclink/api/v1/publish/product-media/asset-9",
            title: "product-image",
            mediaType: "IMAGE",
        }],
    };
    render(
        <ProductEditDialog
            product={onDisk}
            token="token"
            requestUuid="req-1"
            onClose={jest.fn()}
            onSaved={jest.fn().mockResolvedValue(undefined)}
        />
    );

    fireEvent.change(screen.getByLabelText("Description"), {
        target: { value: "Rewritten" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => expect(pubApi.post).toHaveBeenCalled());
    // An unchanged gallery is not "media changed", so the save carries no list
    // at all and the picture row is left exactly as it is.
    expect(updatePayload()).not.toHaveProperty("listPicProMap");
});
