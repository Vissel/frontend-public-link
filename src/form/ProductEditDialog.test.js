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
    pubApi.post.mockResolvedValue({ data: {} });
    global.URL.createObjectURL = jest.fn(() => "blob:product-media");
    global.URL.revokeObjectURL = jest.fn();
});

it("saves the edited description without replacing unchanged media", async () => {
    render(
        <ProductEditDialog
            product={product}
            token="token"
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
    expect(pubApi.post.mock.calls[0][1]).not.toHaveProperty("listPicProMap");
});

it("sends the stock field as the sellable total, not the sold quantity", async () => {
    render(
        <ProductEditDialog
            product={product}
            token="token"
            onClose={jest.fn()}
            onSaved={jest.fn().mockResolvedValue(undefined)}
        />
    );

    fireEvent.change(screen.getByLabelText("Total Available"), {
        target: { value: "25" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() => expect(pubApi.post).toHaveBeenCalled());
    const payload = pubApi.post.mock.calls[0][1];
    // amount is the sold quantity and must come back unchanged; the seller
    // edited the total they can sell.
    expect(payload.amount).toBe(10);
    expect(payload.totalAmount).toBe(25);
});

it("uploads one video with its media type and saves it with the description", async () => {
    render(
        <ProductEditDialog
            product={product}
            token="token"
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
    const payload = pubApi.post.mock.calls[0][1];
    expect(payload.description).toBe("Old description");
    expect(payload.listPicProMap).toHaveLength(2);
    expect(payload.listPicProMap[1]).toEqual(expect.objectContaining({
        data: "data:video/mp4;base64,dmlkZW8=",
        mediaType: "VIDEO",
        title: "product-video",
    }));
});
