import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "../i18n";
import { pubApi } from "../api";
import PickerProvider from "../components/PickerProvider";
import SaleWindowEditDialog from "./SaleWindowEditDialog";

jest.mock("../api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
}));

const environment = {
    requestUUID: "uuid-1",
    productName: "Yoga of Tung",
    plannedStartedAt: "2026-11-26 20:00:00",
    plannedEndedAt: "2026-11-30 23:38:00",
};

const copyWeek = {
    // Far enough out that the fixture stays a FUTURE extension as wall-clock
    // time advances; the suite pins the copy-week extension flow, not a date.
    endAt: "2027-12-10T23:59",
    sourceStart: "2027-11-27",
    sourceEnd: "2027-12-03",
    targetStart: "2027-12-04",
    targetEnd: "2027-12-10",
    classCount: 9,
};

const renderCopyWeek = (overrides = {}) => {
    const onSaved = jest.fn();
    const onClose = jest.fn();
    render(
        <PickerProvider>
            <SaleWindowEditDialog
                open
                environment={environment}
                copyWeek={copyWeek}
                suggestedEndValue={copyWeek.endAt}
                onSaved={onSaved}
                onClose={onClose}
                {...overrides}
            />
        </PickerProvider>
    );
    return { onSaved, onClose };
};

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    jest.clearAllMocks();
    pubApi.post.mockImplementation((url) => {
        if (url.endsWith("/sellerPlan/check")) {
            return Promise.resolve({ data: { coverageEndedDate: "2027-01-31 23:59:00" } });
        }
        return Promise.resolve({ data: {} });
    });
});

/**
 * "Copy this week's classes to next week" is a sale-window extension: yoga
 * classes repeat weekly, so the dialog must show the source and target weeks,
 * prefill the target week's end, and submit exactly that datetime.
 */
describe("SaleWindowEditDialog copy-week mode", () => {
    it("shows both weeks and prefills the target end", async () => {
        renderCopyWeek();

        expect(screen.getByText("Copy this week's classes to next week")).toBeInTheDocument();
        expect(screen.getByText(
            "This week: 27/11/2027 – 03/12/2027 (9 classes)"
        )).toBeInTheDocument();
        expect(screen.getByText("Next week: 04/12/2027 – 10/12/2027")).toBeInTheDocument();
        // The picker may print the adapter's day/month order; the datetime we
        // prefilled is what matters here.
        expect(screen.getByLabelText("New sale end").value)
            .toMatch(/^(10\/12\/2027|12\/10\/2027) 23:59$/);
        expect(screen.queryByRole("button", { name: "Close now" })).toBeNull();
        // Flush the asynchronous plan-coverage load.
        await screen.findByText(/2027-01-31 23:59/);
    });

    it("extends the sale to the confirmed datetime", async () => {
        const { onSaved, onClose } = renderCopyWeek();

        fireEvent.click(screen.getByRole("button", { name: "Extend to 10/12/2027 23:59" }));

        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
            "/api/v1/seller/environment/updateWindow",
            { requestUuid: "uuid-1", endAt: new Date(2027, 11, 10, 23, 59).getTime() }
        ));
        await waitFor(() => expect(onSaved).toHaveBeenCalled());
        await waitFor(() => expect(onClose).toHaveBeenCalled());
    });

    it("keeps the plain edit dialog when no copy-week request is set", async () => {
        render(
            <PickerProvider>
                <SaleWindowEditDialog
                    open
                    environment={environment}
                    onSaved={jest.fn()}
                    onClose={jest.fn()}
                />
            </PickerProvider>
        );

        expect(screen.getByText("Edit sale window")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Close now" })).toBeInTheDocument();
        expect(screen.getByLabelText("New end time").value)
            .toMatch(/^(30\/11\/2026|11\/30\/2026) 23:38$/);
        // Flush the asynchronous plan-coverage load.
        await screen.findByText(/2027-01-31 23:59/);
    });
});

/**
 * Admins edit another seller's window: the submit goes to the admin mirror and
 * the caller's own plan coverage is neither fetched nor shown, because the
 * server caps the extension against the owner's plan.
 */
describe("SaleWindowEditDialog admin mode", () => {
    it("submits through the admin endpoint and skips plan coverage", async () => {
        const onSaved = jest.fn();
        const onClose = jest.fn();
        render(
            <PickerProvider>
                <SaleWindowEditDialog
                    open
                    adminMode
                    environment={environment}
                    suggestedEndValue="2026-12-20T23:59"
                    onSaved={onSaved}
                    onClose={onClose}
                />
            </PickerProvider>
        );

        expect(screen.getByText("Edit sale window")).toBeInTheDocument();
        expect(screen.queryByText(/Plan covers until/)).toBeNull();
        expect(pubApi.post).not.toHaveBeenCalledWith("/api/v1/sellerPlan/check");

        fireEvent.click(screen.getByRole("button", { name: "Save" }));

        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
            "/admin/v1/environment/updateWindow",
            { requestUuid: "uuid-1", endAt: new Date(2026, 11, 20, 23, 59).getTime() }
        ));
        await waitFor(() => expect(onSaved).toHaveBeenCalled());
        await waitFor(() => expect(onClose).toHaveBeenCalled());
    });
});