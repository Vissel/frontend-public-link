import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import api from "../api";
import i18n from "../i18n";
import PlanCatalogManageDialog from "./PlanCatalogManageDialog";

jest.mock("../api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
    CONTEXT_PATH: "/publiclink",
}));

const ACTIVE_SHOWN = {
    planCode: "P-1",
    fee: 30000,
    planDay: 7,
    envCount: 1,
    description: "Weekly product link",
    planGroup: "PRODUCT",
    planState: "ACTIVE",
    hidden: false,
};

const INACTIVE_HIDDEN = {
    planCode: "P-2",
    fee: 99000,
    planDay: 30,
    envCount: 5,
    description: "Booking month",
    planGroup: "BOOKING",
    planState: "INACTIVE",
    hidden: true,
};

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    jest.clearAllMocks();
    api.get.mockResolvedValue({ data: { items: [ACTIVE_SHOWN, INACTIVE_HIDDEN] } });
    api.post.mockResolvedValue({ data: {} });
});

describe("PlanCatalogManageDialog", () => {
    it("lists every catalog entry with its state and visibility", async () => {
        render(<PlanCatalogManageDialog open onClose={jest.fn()} />);

        expect(api.get).toHaveBeenCalledWith("/publiclink/admin/v1/paymentPlan/all");
        expect(await screen.findByText(/30,000 ₫/)).toBeInTheDocument();
        expect(screen.getByText("Weekly product link")).toBeInTheDocument();
        expect(screen.getAllByText("Active")).toHaveLength(1);
        expect(screen.getAllByText("Inactive")).toHaveLength(1);
        expect(screen.getByText("Shown")).toBeInTheDocument();
        expect(screen.getByText("Hidden")).toBeInTheDocument();
    });

    it("deactivates a plan and reloads the list, staying open", async () => {
        const onClose = jest.fn();
        render(<PlanCatalogManageDialog open onClose={onClose} />);

        fireEvent.click(await screen.findByRole("button", { name: "Deactivate" }));

        await waitFor(() => expect(api.post).toHaveBeenCalledWith(
            "/publiclink/admin/v1/paymentPlan/state",
            { planCode: "P-1", planState: "INACTIVE" }
        ));
        expect(await screen.findByText(/can no longer be used/)).toBeInTheDocument();
        // A set-style switch: the dialog keeps the admin working on the list.
        expect(onClose).not.toHaveBeenCalled();
        expect(api.get).toHaveBeenCalledTimes(2);
    });

    it("hides a plan through the visibility endpoint", async () => {
        render(<PlanCatalogManageDialog open onClose={jest.fn()} />);

        fireEvent.click(await screen.findByRole("button", { name: "Hide" }));

        await waitFor(() => expect(api.post).toHaveBeenCalledWith(
            "/publiclink/admin/v1/paymentPlan/visibility",
            { planCode: "P-1", hidden: true }
        ));
        expect(await screen.findByText(/left out of the plan listings/)).toBeInTheDocument();
    });

    it("activates a plan that was switched off", async () => {
        render(<PlanCatalogManageDialog open onClose={jest.fn()} />);

        fireEvent.click(await screen.findByRole("button", { name: "Activate" }));

        await waitFor(() => expect(api.post).toHaveBeenCalledWith(
            "/publiclink/admin/v1/paymentPlan/state",
            { planCode: "P-2", planState: "ACTIVE" }
        ));
    });

    it("shows the reason the server refused the switch", async () => {
        api.post.mockRejectedValue({
            response: { data: { errorMessage: "Payment plan not found: P-1" } },
        });
        render(<PlanCatalogManageDialog open onClose={jest.fn()} />);

        fireEvent.click(await screen.findByRole("button", { name: "Hide" }));

        expect(await screen.findByText("Payment plan not found: P-1")).toBeInTheDocument();
    });

    it("filters the catalog by purpose group", async () => {
        render(<PlanCatalogManageDialog open onClose={jest.fn()} />);

        fireEvent.click(await screen.findByRole("button", { name: "Booking" }));

        expect(await screen.findByText(/99,000 ₫/)).toBeInTheDocument();
        expect(screen.queryByText(/30,000 ₫/)).not.toBeInTheDocument();
    });
});
