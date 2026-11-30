import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "../i18n";
import { pubApi } from "../api";
import AdminExtendPlanDialog from "./AdminExtendPlanDialog";

jest.mock("../api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
}));

// The transfer panel fetches the public payment page payload; this suite only
// covers the order -> mark-paid steps.
jest.mock("../components/PaymentInfoPanel", () => () => null);

const activePlan = {
    planUserCode: "PU-1",
    displayName: "Yoga monthly",
    planState: "ACTIVE",
    endedDate: "2026-12-09 00:00:00",
    remaining: 1,
    planDay: 5,
    paymentStatus: "PAID",
};

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    jest.clearAllMocks();
    pubApi.get.mockImplementation((url) => {
        if (url.endsWith("/paymentPlan/userPlans")) {
            return Promise.resolve({ data: { total: 1, items: [activePlan] } });
        }
        return Promise.resolve({ data: {} });
    });
    pubApi.post.mockImplementation((url) => {
        if (url.endsWith("/paymentPlan/extend")) {
            return Promise.resolve({
                data: {
                    planUserCode: "PU-1",
                    extensionPlanUserCode: "PU-2",
                    days: 5,
                    fee: 50000,
                    extendedEndDate: "2026-12-14 00:00:00",
                    paymentUrl: "/payment?token=TOK",
                    status: "CREATE",
                },
            });
        }
        if (url.endsWith("/publish/payment/info")) {
            return Promise.resolve({ data: { amount: 50000 } });
        }
        if (url.endsWith("/payment/markPaid")) {
            return Promise.resolve({ data: 1 });
        }
        return Promise.resolve({ data: {} });
    });
});

/**
 * The admin extension keeps the seller's three-step money flow: create the
 * waiting order with its payment link, show the transfer panel, then mark it
 * paid so the plan end actually moves.
 */
describe("AdminExtendPlanDialog", () => {
    it("extends a running plan then marks the order paid", async () => {
        const onSaved = jest.fn();
        render(
            <AdminExtendPlanDialog open username="micro02" onClose={jest.fn()} onSaved={onSaved} />
        );

        fireEvent.click(await screen.findByRole("button", { name: "Extend" }));

        // The days field opens prefilled with the plan's own length.
        const daysInput = screen.getByLabelText(/Days to add/);
        expect(daysInput.value).toBe("5");

        fireEvent.click(screen.getByRole("button", { name: "Create payment order" }));

        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
            "/admin/v1/paymentPlan/extend",
            { planUserCode: "PU-1", days: 5 }
        ));

        expect(await screen.findByText(
            "Extension order: 5 day(s), 50,000 VND"
        )).toBeInTheDocument();
        expect(screen.getByText("End date once paid: 2026-12-14 00:00:00")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Mark paid" }));

        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
            "/admin/v1/paymentPlan/payment/markPaid",
            { planUserCodes: ["PU-2"], note: "", startAt: null }
        ));
        expect(await screen.findByText(
            "Payment marked paid; the plan end has moved."
        )).toBeInTheDocument();
        await waitFor(() => expect(onSaved).toHaveBeenCalled());
    });
});
