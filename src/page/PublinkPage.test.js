import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "../i18n";
import { pubApi } from "../api";
import PublinkPage from "./PublinkPage";

let mockRole = "ADMIN";
let mockUsername = "micro01";
let mockSearch = "?token=token";
let mockParams = {};

jest.mock("../api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
}));

// Replaced wholesale: this page only needs the token location, and loading the
// real package drags in the react-router/dom subpath, which Jest cannot resolve.
// The search string and route params are switchable so the short-link mode has
// its own entry point.
jest.mock("react-router-dom", () => ({
    useLocation: () => ({ search: mockSearch }),
    useNavigate: () => jest.fn(),
    useParams: () => mockParams,
}));

jest.mock("../AuthContext", () => ({
    useAuth: () => ({ userRole: mockRole, username: mockUsername }),
}));

// The page around the title is covered by its own suites; this suite only needs
// the product cards and the header notices to render.
jest.mock("../components/comment/CommentSection", () => () => null);
jest.mock("../components/EnvironmentTransferCard", () => () => null);
jest.mock("../components/ShareLinkQrButton", () => () => null);

let mockWindowDialogProps = null;
jest.mock("../form/SaleWindowEditDialog", () => (props) => {
    mockWindowDialogProps = props;
    return null;
});

// Stand-in for the calendar: exposes the copy-week trigger and the week the
// page wants the calendar to focus after the extension.
jest.mock("../components/YogaSection", () => (props) => (
    <div>
        <span data-testid="focus-week">{props.focusWeekStart}</span>
        {props.onCopyWeekToNextWeek && (
            <button
                type="button"
                onClick={() => props.onCopyWeekToNextWeek({
                    endAt: "2026-12-10T23:59",
                    sourceStart: "2026-11-27",
                    sourceEnd: "2026-12-03",
                    targetStart: "2026-12-04",
                    targetEnd: "2026-12-10",
                    classCount: 9,
                })}
            >
                copy-week
            </button>
        )}
    </div>
));

const saleSpace = (overrides = {}) => ({
    reqUuid: "uuid-1",
    publicLink: "token",
    isSellerView: false,
    envState: "ACTIVE",
    productType: "STANDARD",
    sellerFullName: "Micro One",
    sellerUsername: "micro01",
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
    mockUsername = "micro01";
    mockSearch = "?token=token";
    mockParams = {};
});

describe("PublinkPage short link", () => {
    it("loads the sale space by slug and needs no token in the URL", async () => {
        mockRole = "BUYER";
        mockSearch = "";
        mockParams = { slug: "micro-one-cha-bo-hue-ab12cd34" };
        stubApi(saleSpace({
            publicLink: "/s/micro-one-cha-bo-hue-ab12cd34",
            linkToken: "minted-token",
        }));
        renderPage();

        expect(await screen.findByText("Cha bo Hue")).toBeInTheDocument();
        expect(pubApi.post).toHaveBeenCalledWith(
            "/api/v1/publish/publink",
            {},
            { params: { slug: "micro-one-cha-bo-hue-ab12cd34", mediaMode: "reference" } }
        );
        expect(pubApi.post).not.toHaveBeenCalledWith(
            "/api/v1/publish/publink",
            {},
            expect.objectContaining({ params: expect.objectContaining({ token: expect.anything() }) })
        );
    });

    it("copies the short share link instead of the token URL", async () => {
        mockRole = "SELLER";
        mockSearch = "";
        mockParams = { slug: "micro-one-cha-bo-hue-ab12cd34" };
        stubApi(saleSpace({
            isSellerView: true,
            publicLink: "/s/micro-one-cha-bo-hue-ab12cd34",
            linkToken: "minted-token",
        }));
        const writeText = jest.fn().mockResolvedValue(undefined);
        Object.defineProperty(navigator, "clipboard", {
            value: { writeText },
            configurable: true,
        });
        renderPage();

        fireEvent.click(await screen.findByRole("button", { name: "Share link" }));

        await waitFor(() => expect(writeText).toHaveBeenCalledWith(
            `${window.location.origin}/s/micro-one-cha-bo-hue-ab12cd34`
        ));
        delete navigator.clipboard;
    });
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

    it("keeps the pencil for the owning seller when the token-owner flag is false", async () => {
        mockRole = "SELLER";
        mockUsername = "micro01";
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

    it("hides the pencil from another seller opening the link", async () => {
        mockRole = "SELLER";
        mockUsername = "micro02";
        stubApi(saleSpace({ isSellerView: false }));
        renderPage();

        expect(await screen.findByText("Cha bo Hue")).toBeInTheDocument();
        expect(
            screen.queryByRole("button", { name: "Edit product title" })
        ).not.toBeInTheDocument();
        expect(pubApi.post).not.toHaveBeenCalledWith(
            "/api/v1/seller/product/title",
            expect.anything()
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

describe("PublinkPage yoga copy week", () => {
    it("turns the yoga copy-week action into the prefilled window confirmation", async () => {
        mockRole = "SELLER";
        stubApi(saleSpace({ productType: "YOGA_BOOKING", isSellerView: true }));
        renderPage();

        fireEvent.click(await screen.findByRole("button", { name: "copy-week" }));

        expect(mockWindowDialogProps.copyWeek).toEqual({
            endAt: "2026-12-10T23:59",
            sourceStart: "2026-11-27",
            sourceEnd: "2026-12-03",
            targetStart: "2026-12-04",
            targetEnd: "2026-12-10",
            classCount: 9,
        });
        expect(mockWindowDialogProps.suggestedEndValue).toBe("2026-12-10T23:59");

        await act(async () => {
            mockWindowDialogProps.onSaved();
        });

        expect(await screen.findByText(
            "Sale extended. Next week's classes are now bookable."
        )).toBeInTheDocument();
        await waitFor(() => expect(screen.getByTestId("focus-week"))
            .toHaveTextContent("2026-12-04"));
    });
});

describe("PublinkPage admin seller view", () => {
    const openWindowThroughCopyWeek = async () => {
        fireEvent.click(await screen.findByRole("button", { name: "copy-week" }));
    };

    it("edits the sale window through the admin route", async () => {
        mockRole = "ADMIN";
        stubApi(saleSpace({ productType: "YOGA_BOOKING", isSellerView: true }));
        renderPage();

        await openWindowThroughCopyWeek();

        expect(mockWindowDialogProps.adminMode).toBe(true);
    });

    it("leaves the seller route to the owner of the page", async () => {
        mockRole = "SELLER";
        stubApi(saleSpace({ productType: "YOGA_BOOKING", isSellerView: true }));
        renderPage();

        await openWindowThroughCopyWeek();

        expect(mockWindowDialogProps.adminMode).toBe(false);
    });

    it("shows the seller actions to an admin the server reports as the seller view", async () => {
        mockRole = "ADMIN";
        stubApi(saleSpace({ isSellerView: true }));
        renderPage();

        expect(await screen.findByRole("button", { name: "Share link" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Export Excel" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Edit Product" })).toBeInTheDocument();
    });
});

describe("PublinkPage standard product showcase", () => {
    it("shows the saved description and a playable video attachment", async () => {
        mockRole = "BUYER";
        stubApi(saleSpace({
            listProduct: [{
                productId: 7,
                productName: "Cha bo Hue",
                description: "A rich slow-cooked broth with beef and herbs.",
                amount: 10,
                unit: "VND",
                price: 1000,
                total_amount: 10,
                listPicProMap: [{
                    data: "data:video/mp4;base64,AAA",
                    title: "product-video",
                    mediaType: "VIDEO",
                }],
            }],
        }));
        renderPage();

        expect(await screen.findByText("A rich slow-cooked broth with beef and herbs.")).toBeInTheDocument();
        expect(screen.getByLabelText("Product video: Cha bo Hue")).toHaveAttribute("controls");
        expect(screen.queryByAltText("Cha bo Hue")).not.toBeInTheDocument();
    });
});

describe("PublinkPage order placement", () => {
    it("shows the server refusal instead of pretending the order succeeded", async () => {
        mockRole = "BUYER";
        const payload = saleSpace({ availableAmount: 10 });
        pubApi.post.mockImplementation((url) => {
            if (url.endsWith("/api/v1/publish/order")) {
                return Promise.resolve({
                    data: { success: false, errorMessage: "No products available" },
                });
            }
            if (url.endsWith("/api/v1/publish/publink")) {
                return Promise.resolve({ data: payload });
            }
            return Promise.resolve({ data: {} });
        });
        renderPage();

        expect(await screen.findByRole("heading", { name: "Place an Order" })).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText(/Your Name/), {
            target: { value: "Buyer" },
        });
        fireEvent.click(screen.getByRole("button", { name: "Place Order" }));

        expect(await screen.findByText("No products available")).toBeInTheDocument();
    });
});

describe("PublinkPage header product picture", () => {
    // Decorative cover: it must never carry the product name as alt text, or a
    // failed image would render that name as stray text beside the status chips.
    // A decorative image has role "presentation", so RTL cannot reach it by role
    // or label; this single lookup is the one place that needs the container.
    /* eslint-disable testing-library/no-node-access, testing-library/no-container */
    const headerPicture = (container) =>
        container.querySelector('img[src="data:image/png;base64,AAA"]');
    /* eslint-enable testing-library/no-node-access, testing-library/no-container */

    it("shows the first product picture in the header without naming it", async () => {
        stubApi(saleSpace({
            listProduct: [
                {
                    productId: 7,
                    productName: "Cha bo Hue",
                    amount: 10,
                    unit: "VND",
                    price: 1000,
                    total_amount: 0,
                    listPicProMap: [{ data: "data:image/png;base64,AAA", title: "cover" }],
                },
            ],
        }));
        const { container } = renderPage();

        await waitFor(() => expect(headerPicture(container)).not.toBeNull());
        expect(headerPicture(container).getAttribute("alt")).toBe("");
        expect(screen.queryByAltText("Cha bo Hue")).not.toBeInTheDocument();
    });

    it("renders no header picture when the product has none", async () => {
        stubApi(saleSpace());
        const { container } = renderPage();

        expect(await screen.findByText("Cha bo Hue")).toBeInTheDocument();
        expect(headerPicture(container)).toBeNull();
    });
});