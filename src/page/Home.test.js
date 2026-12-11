import { act, fireEvent, render, screen, within } from "@testing-library/react";
import i18n from "../i18n";
import { pubApi } from "../api";
import Home from "./Home";

const mockNavigate = jest.fn();

jest.mock("../api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
}));

jest.mock("../AuthContext", () => ({
    useAuth: () => ({
        username: "seller-1",
        roles: ["seller"],
        hasAnyRole: (list) => (list || []).includes("seller"),
        logout: jest.fn(),
    }),
}));

jest.mock("react-router-dom", () => ({
    useLocation: () => ({ state: null }),
    useNavigate: () => mockNavigate,
}));

jest.mock("../form/SellerGenerateForm", () => () => null);
jest.mock("../form/SaleWindowEditDialog", () => () => null);
jest.mock("../components/ShareLinkQrButton", () => () => null);

const environments = [
    {
        requestUUID: "uuid-active",
        productId: 1,
        productName: "Active product",
        publicLink: "/publink?token=active",
        envStatus: true,
        createdAt: "2026-12-01",
        plannedStartedAt: "2026-12-01",
        plannedEndedAt: "2026-12-31",
        orderTotal: 0,
    },
    {
        requestUUID: "uuid-inactive",
        productId: 2,
        productName: "Inactive product",
        publicLink: "/publink?token=inactive",
        envStatus: false,
        createdAt: "2026-11-30",
        plannedStartedAt: "2026-11-30",
        plannedEndedAt: "2026-11-31",
        orderTotal: 0,
    },
];

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    jest.clearAllMocks();
    pubApi.post.mockImplementation((url) => {
        if (url === "/api/v1/seller/getInfo") {
            return Promise.resolve({
                status: 200,
                data: { name: "Seller One", fullName: "Nguyen Van A", username: "seller-1" },
            });
        }
        if (url === "/api/v1/seller/listRequest") {
            return Promise.resolve({
                status: 200,
                data: { total: environments.length, listSaleEnv: environments },
            });
        }
        if (url === "/api/v1/sellerPlan/check") {
            return Promise.resolve({ data: { allowed: true, remaining: 1 } });
        }
        return Promise.resolve({ data: {} });
    });
});

it("keeps an inactive link closed to navigation, notices the seller, and disables title editing", async () => {
    render(<Home />);

    expect(await screen.findByRole("heading", { name: "Seller Home - Nguyen Van A" })).toBeInTheDocument();
    expect(screen.queryByText("Username seller-1")).not.toBeInTheDocument();
    const inactiveTitle = await screen.findByText("Inactive product");
    expect(screen.getByText("Active product")).toBeInTheDocument();

    // The inactive row must not expose the title editor.
    expect(screen.getAllByRole("button", { name: "Edit product title" })).toHaveLength(1);

    jest.useFakeTimers();
    try {
        fireEvent.click(screen.getByText("Inactive"));
        expect(mockNavigate).not.toHaveBeenCalled();
        expect(screen.getByText(
            "This product link is inactive and cannot be accessed."
        )).toBeInTheDocument();

        act(() => {
            jest.advanceTimersByTime(2999);
        });
        expect(screen.getByText(
            "This product link is inactive and cannot be accessed."
        )).toBeInTheDocument();

        act(() => {
            jest.advanceTimersByTime(1);
        });
        expect(screen.queryByText(
            "This product link is inactive and cannot be accessed."
        )).not.toBeInTheDocument();
    } finally {
        jest.useRealTimers();
    }

    expect(inactiveTitle).toBeInTheDocument();
});

it("falls back to username when no full name exists", async () => {
    pubApi.post.mockImplementation((url) => {
        if (url === "/api/v1/seller/getInfo") {
            return Promise.resolve({ status: 200, data: { username: "seller-1" } });
        }
        if (url === "/api/v1/seller/listRequest") {
            return Promise.resolve({ status: 200, data: { total: 0, listSaleEnv: [] } });
        }
        return Promise.resolve({ status: 200, data: {} });
    });

    render(<Home />);

    expect(await screen.findByRole("heading", { name: "Seller Home - seller-1" })).toBeInTheDocument();
});

it("still navigates when an active product row is clicked", async () => {
    render(<Home />);

    await screen.findByText("Active product");
    fireEvent.click(screen.getByText("Active"));

    expect(mockNavigate).toHaveBeenCalledWith("/publink?token=active");
});

it("opens the Manage page for a row with the environments section preselected", async () => {
    render(<Home />);

    await screen.findByText("Active product");
    fireEvent.click(screen.getAllByRole("button", { name: "Manage" })[0]);

    const target = mockNavigate.mock.calls[0][0];
    expect(target).toContain("/manage?");
    expect(target).toContain("requestUuid=uuid-active");
    expect(target).toContain("expand=saleEnvironments");
    // The row-level navigation must not fire as well.
    expect(target).not.toBe("/publink?token=active");
});

it("links the booking history card to the Manage page", async () => {
    render(<Home />);

    await screen.findByText("Active product");
    const card = screen.getByTestId("booking-history-card");
    fireEvent.click(within(card).getByRole("button", { name: "Manage" }));

    expect(mockNavigate).toHaveBeenCalledWith("/manage?expand=history");
});
