import { fireEvent, render, screen } from "@testing-library/react";
import i18n from "../i18n";
import { pubApi } from "../api";
import YogaPlansManager from "./YogaPlansManager";

jest.mock("../api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
}));

const datePlan = (overrides = {}) => ({
    sellerPlanCode: "plan-1",
    envId: "env-1",
    buyerName: "Buyer One",
    buyerUsername: "buyer.one",
    buyerEmail: "buyer@example.com",
    quotaType: "DAYS",
    totalDays: 7,
    usedDays: 2,
    usedBookings: 0,
    remainingDays: 5,
    validFrom: "2026-11-26",
    validUntil: "2026-12-04",
    expired: false,
    amountVnd: 15000,
    state: "ACTIVE",
    passwordSet: true,
    ...overrides,
});

const renderPlans = async (plans) => {
    pubApi.get.mockImplementation((url) => {
        if (url.endsWith("/environments")) {
            return Promise.resolve({ data: [{ envId: "env-1", publicLink: "token", productName: "Yoga" }] });
        }
        if (url.endsWith("/plan/list")) {
            return Promise.resolve({ data: plans });
        }
        return Promise.resolve({ data: [] });
    });
    render(<YogaPlansManager />);
    await screen.findByText(plans[0].buyerName);
};

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => jest.clearAllMocks());

describe("YogaPlansManager date package countdown", () => {
    it("shows days remaining and the end date even with zero bookings", async () => {
        await renderPlans([datePlan()]);

        expect(screen.getByText("5/7 days left")).toBeInTheDocument();
        expect(screen.getByText("Valid until 04/12/2026")).toBeInTheDocument();
        expect(screen.getByText("0 bookings used")).toBeInTheDocument();
    });

    it("marks a date package expired after its inclusive end date", async () => {
        await renderPlans([datePlan({
            usedDays: 7,
            remainingDays: 0,
            validUntil: "2026-11-27",
            expired: true,
        })]);

        expect(screen.getByText("0/7 days left")).toBeInTheDocument();
        expect(screen.getByText("Expired")).toBeInTheDocument();
        expect(screen.queryByText("Active")).not.toBeInTheDocument();
    });

    it("locks the unit selector for an existing date package from day one", async () => {
        await renderPlans([datePlan({ usedDays: 0, remainingDays: 7 })]);

        fireEvent.click(screen.getByRole("button", { name: "Edit" }));

        expect(screen.getByLabelText("Package counts")).toHaveAttribute("aria-disabled", "true");
        expect(screen.getByText("The unit cannot change once the package has started.")).toBeInTheDocument();
    });

    it("keeps booking-count packages displayed as used bookings", async () => {
        await renderPlans([datePlan({
            quotaType: "BOOKINGS",
            usedDays: 2,
            usedBookings: 3,
            remainingDays: 4,
            validFrom: null,
            validUntil: null,
        })]);

        expect(screen.getByText("3/7")).toBeInTheDocument();
        expect(screen.getByText("2 days used")).toBeInTheDocument();
        expect(screen.queryByText(/days left/)).not.toBeInTheDocument();
    });
});
