import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "../i18n";
import { pubApi } from "../api";
import PublinkPage from "./PublinkPage";

let mockRole = "ADMIN";

jest.mock("../api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
}));

// Replaced wholesale: this page only needs the token location, and loading the
// real package drags in the react-router/dom subpath, which Jest cannot resolve.
jest.mock("react-router-dom", () => ({
    useLocation: () => ({ search: "?token=token" }),
    useNavigate: () => jest.fn(),
}));

jest.mock("../AuthContext", () => ({
    useAuth: () => ({ userRole: mockRole }),
}));

// The page around the title is covered by its own suites; this suite only needs
// the product cards and the header notices to render.
jest.mock("../components/comment/CommentSection", () => () => null);
jest.mock("../components/EnvironmentTransferCard", () => () => null);
jest.mock("../components/ShareLinkQrButton", () => () => null);
jest.mock("../form/SaleWindowEditDialog", () => () => null);

const saleSpace = (overrides = {}) => ({
    reqUuid: "uuid-1",
    publicLink: "token",
    isSellerView: false,
    envState: "ACTIVE",
    productType: "STANDARD",
    sellerFullName: "Micro One",
    listProduct: [
        {
            productId: 7,
            productName: "Cha bo Hue",
            amount: 10,
            unit: "VND",
            price: 1000,
            total_amount: 0,
            listPicProMap: [],
        },
    ],
    listOrder: [],
    ...overrides,
});

const stubApi = (payload) => {
    pubApi.post.mockImplementation((url) => {
        if (url.endsWith("/api/v1/publish/publink")) {
            return Promise.resolve({ data: payload });
        }
        if (url.endsWith("/product/title")) {
            return Promise.resolve({
                data: { productId: 7, productName: "New name" },
            });
        }
        return Promise.resolve({ data: {} });
    });
};

const renderPage = () => render(<PublinkPage />);

const saveTitle = async (title) => {
    fireEvent.click(await screen.findByRole("button", { name: "Edit product title" }));
    const input = screen.getByLabelText(/^Product title/);
    fireEvent.change(input, { target: { value: title } });
    fireEvent.submit(input);
};

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    jest.clearAllMocks();
    mockRole = "ADMIN";
});

describe("PublinkPage product title editing", () => {
    it("lets an admin rename the title of the linked product", async () => {
        stubApi(saleSpace());
        renderPage();

        await saveTitle("New name");

        await waitFor(() =>
            expect(pubApi.post).toHaveBeenCalledWith("/admin/v1/product/title", {
                productId: 7,
                title: "New name",
            })
        );
    });

    it("keeps the seller pencil when the token-owner flag is false", async () => {
        mockRole = "SELLER";
        stubApi(saleSpace({ isSellerView: false }));
        renderPage();

        await saveTitle("New name");

        await waitFor(() =>
            expect(pubApi.post).toHaveBeenCalledWith("/api/v1/seller/product/title", {
                productId: 7,
                title: "New name",
            })
        );
    });

    it("shows the plain title without a pencil to a buyer", async () => {
        mockRole = "BUYER";
        stubApi(saleSpace());
        renderPage();

        expect(await screen.findByText("Cha bo Hue")).toBeInTheDocument();
        expect(
            screen.queryByRole("button", { name: "Edit product title" })
        ).not.toBeInTheDocument();
    });
});