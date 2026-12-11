import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { pubApi } from "../api";
import i18n from "../i18n";
import PickerProvider from "../components/PickerProvider";
import EnvironmentTimeDialog from "./EnvironmentTimeDialog";

jest.mock("../api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
}));

const PLAN = {
    planUserCode: "PU-1",
    planState: "ACTIVE",
    planGroup: "PRODUCT",
    fee: 30000,
    planDay: 5,
    envQuota: 2,
    remaining: 1,
    endedDate: "2027-12-09 00:00:00",
    extendDays: null,
    convertsPlanUserCode: null,
};

const ORDER_ROW = {
    planUserCode: "PU-9",
    planState: "ACTIVE",
    planGroup: "PRODUCT",
    fee: 15000,
    planDay: 3,
    envQuota: 0,
    remaining: 0,
    endedDate: "2027-12-12 00:00:00",
    extendDays: 5,
    convertsPlanUserCode: null,
};

const environment = {
    requestUUID: "REQ-1",
    sellerName: "micro02",
    productName: "Yoga class",
    plannedStartedAt: "2026-12-01T08:00",
    plannedEndedAt: "2026-12-07T08:00",
};

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    jest.clearAllMocks();
    pubApi.get.mockResolvedValue({ data: { total: 2, items: [PLAN, ORDER_ROW] } });
    pubApi.post.mockResolvedValue({ data: {} });
});

const renderDialog = (props) => render(
    <PickerProvider>
        <EnvironmentTimeDialog
            open
            onClose={jest.fn()}
            onSaved={jest.fn()}
            environment={environment}
            {...props}
        />
    </PickerProvider>
);

describe("EnvironmentTimeDialog", () => {
    it("activates a closed link for the chosen hours, charged to the selected plan", async () => {
        const onClose = jest.fn();
        const onSaved = jest.fn();
        renderDialog({ action: "activate", onClose, onSaved });

        // Only plans that are running in their own right are offered; the
        // extension order row carries no slot of its own.
        fireEvent.click(await screen.findByRole("button", { name: "Select" }));
        fireEvent.change(screen.getByLabelText(/Open for/), { target: { value: "5" } });
        fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

        await waitFor(() => expect(onSaved).toHaveBeenCalled());
        expect(pubApi.post).toHaveBeenCalledWith("/admin/v1/environment/activate", {
            requestUuid: "REQ-1",
            planUserCode: "PU-1",
            startAt: expect.any(Number),
            durationHours: 5,
        });
        expect(onClose).toHaveBeenCalled();
    });

    it("refuses to activate without charging the link to a plan", async () => {
        renderDialog({ action: "activate" });

        fireEvent.change(await screen.findByLabelText(/Open for/), { target: { value: "5" } });
        fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

        expect(await screen.findByText(/Select the payment plan/)).toBeInTheDocument();
        expect(pubApi.post).not.toHaveBeenCalled();
    });

    it("blocks an activation window that runs past the plan deadline", async () => {
        renderDialog({ action: "activate" });

        fireEvent.click(await screen.findByRole("button", { name: "Select" }));
        fireEvent.change(screen.getByLabelText(/Open for/), { target: { value: "200000" } });
        fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

        expect(await screen.findByText(/payment deadline/)).toBeInTheDocument();
        expect(pubApi.post).not.toHaveBeenCalled();
    });

    it("keeps the dialog open with the newly minted public link to copy", async () => {
        pubApi.post.mockResolvedValue({ data: { publicLink: "/publink?token=NEW" } });
        const onClose = jest.fn();
        renderDialog({ action: "extend", onClose });

        fireEvent.click(await screen.findByRole("button", { name: "Select" }));
        fireEvent.change(screen.getByLabelText(/Add hours/), { target: { value: "12" } });
        fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

        expect(await screen.findByText(/new public link/)).toBeInTheDocument();
        // a link meant to be shared must carry the origin, not just the path
        expect(
            screen.getByText(`${window.location.origin}/publink?token=NEW`)
        ).toBeInTheDocument();
        expect(onClose).not.toHaveBeenCalled();
        expect(pubApi.post).toHaveBeenCalledWith("/admin/v1/environment/extend", {
            requestUuid: "REQ-1",
            planUserCode: "PU-1",
            durationHours: 12,
        });
    });

    it("closes a running link immediately when the admin picks close now", async () => {
        const onClose = jest.fn();
        renderDialog({ action: "deactivate", onClose });

        fireEvent.click(await screen.findByRole("button", { name: "Close now" }));

        await waitFor(() => expect(onClose).toHaveBeenCalled());
        expect(pubApi.post).toHaveBeenCalledWith("/admin/v1/environment/deactivate", {
            requestUuid: "REQ-1",
            endAt: null,
        });
        // Deactivation has no new link to hand over, so no plan list is needed.
        expect(pubApi.get).not.toHaveBeenCalled();
    });

    it("surfaces the server refusal reason instead of hiding it", async () => {
        pubApi.post.mockRejectedValue({
            response: { data: { errorMessage: "The selected plan ended on 09/12/2026." } },
        });
        renderDialog({ action: "extend" });

        fireEvent.click(await screen.findByRole("button", { name: "Select" }));
        fireEvent.change(screen.getByLabelText(/Add hours/), { target: { value: "6" } });
        fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

        expect(await screen.findByText("The selected plan ended on 09/12/2026.")).toBeInTheDocument();
    });
});
