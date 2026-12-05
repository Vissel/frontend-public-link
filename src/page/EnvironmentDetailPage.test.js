import { fireEvent, render, screen } from "@testing-library/react";
import i18n from "../i18n";
import api, { pubApi } from "../api";
import PickerProvider from "../components/PickerProvider";
import EnvironmentDetailPage from "./EnvironmentDetailPage";

jest.mock("../api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
}));

jest.mock("react-router-dom", () => ({
    useSearchParams: () => [new URLSearchParams("requestUuid=uuid-1")],
    useNavigate: () => jest.fn(),
}));

jest.mock("../components/BadmintonSection", () => () => (
    <div data-testid="badminton-console" />
));

jest.mock("../components/YogaSection", () => (props) => (
    <div data-testid="yoga-console" data-admin={String(Boolean(props.adminMode))} />
));

jest.mock("../components/ShareLinkQrButton", () => () => null);

const detail = {
    requestUUID: "uuid-1",
    sellerName: "tung",
    productName: "Yoga of Tung",
    plannedEndedAt: "2026-12-31 23:59:00",
    envStatus: true,
    publicLink: "/publink?token=TOK",
    orders: [],
    pricings: [],
};

const saleSpace = (productType) => ({
    productType,
    reqUuid: "uuid-1",
    envState: "ACTIVE",
    plannedEndedAt: "2026-12-31 23:59:00",
    listProduct: [{ productId: 7, productName: "Yoga of Tung" }],
    listOrder: [],
});

const renderPage = () =>
    render(
        <PickerProvider>
            <EnvironmentDetailPage />
        </PickerProvider>
    );

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    jest.clearAllMocks();
    api.get.mockResolvedValue({ data: detail });
    pubApi.post.mockImplementation((url) => {
        if (url.endsWith("/publish/publink")) {
            return Promise.resolve({ data: saleSpace("YOGA_BOOKING") });
        }
        if (url.endsWith("/publish/yoga/classes")) {
            return Promise.resolve({ data: { items: [] } });
        }
        return Promise.resolve({ data: {} });
    });
});

/**
 * The admin detail page is the admin's sale console: it must expose the
 * seller's actions (product edit, sale window, export) and, for yoga, the
 * date-range class list instead of the booking calendar.
 */
describe("EnvironmentDetailPage admin console", () => {
    it("shows the seller tools and the yoga range list", async () => {
        renderPage();

        expect(await screen.findByText("Seller tools")).toBeInTheDocument();
        // The sale space arrives on a second request, so the tools that need it
        // appear a tick later.
        expect(await screen.findByRole("button", { name: "Edit Product" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Edit sale window" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Export Excel" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Extend plan" })).toBeInTheDocument();

        const console = await screen.findByTestId("yoga-console");
        expect(console).toHaveAttribute("data-admin", "true");
        expect(screen.queryByTestId("badminton-console")).toBeNull();
    });

    it("opens the badminton console in admin mode instead of the yoga list", async () => {
        pubApi.post.mockImplementation((url) => {
            if (url.endsWith("/publish/publink")) {
                return Promise.resolve({ data: saleSpace("BADMINTON_COURT") });
            }
            return Promise.resolve({ data: {} });
        });

        renderPage();

        expect(await screen.findByTestId("badminton-console")).toBeInTheDocument();
        expect(screen.queryByTestId("yoga-console")).toBeNull();
    });

    it("offers the window actions that match the environment state", async () => {
        renderPage();

        // A running link can be closed or stretched, not started again.
        expect(await screen.findByRole("button", { name: "Deactivate product link" }))
            .toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Extend sale time" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Activate product link" })).toBeNull();
    });

    it("opens the activate dialog for a closed environment", async () => {
        api.get.mockResolvedValue({ data: { ...detail, envStatus: false } });
        pubApi.get.mockResolvedValue({ data: { items: [] } });

        renderPage();

        fireEvent.click(await screen.findByRole("button", { name: "Activate product link" }));

        expect(await screen.findByText(/charged to a running plan of the seller/)).toBeInTheDocument();
    });
});
