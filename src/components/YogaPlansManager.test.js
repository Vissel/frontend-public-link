import { fireEvent, render, screen, waitFor, act } from "@testing-library/react";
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

const mockEnvsAndPlans = (plans = []) => {
    pubApi.get.mockImplementation((url) => {
        if (url.endsWith("/environments")) {
            return Promise.resolve({ data: [{ envId: "env-1", publicLink: "token", productName: "Yoga" }] });
        }
        if (url.endsWith("/plan/list")) {
            return Promise.resolve({ data: plans });
        }
        return Promise.resolve({ data: [] });
    });
};

const renderPlans = async (plans) => {
    mockEnvsAndPlans(plans);
    render(<YogaPlansManager />);
    await screen.findByText(plans[0].buyerName);
};

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    jest.clearAllMocks();
});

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

describe("YogaPlansManager buyer account picker", () => {
    const openNewPlan = async () => {
        mockEnvsAndPlans([]);
        render(<YogaPlansManager />);
        const newBtn = await screen.findByRole("button", { name: "New plan" });
        fireEvent.click(newBtn);
        // the environment selector is also a combobox; the buyer field is the
        // only one labelled "Buyer"
        return screen.getByLabelText("Buyer");
    };

    const typeQuery = (combobox, value) => {
        fireEvent.change(combobox, { target: { value } });
    };

    it("debounces the search and binds a plan to the selected existing account", async () => {
        jest.useFakeTimers();
        const combobox = await openNewPlan();
        typeQuery(combobox, "Nguyen");

        // nothing fires before the debounce window closes
        await act(async () => { jest.advanceTimersByTime(200); });
        expect(pubApi.get).not.toHaveBeenCalledWith(
            expect.stringContaining("/plan/accounts"), expect.anything());

        pubApi.get.mockImplementation((url, cfg) => {
            if (url.endsWith("/plan/accounts")) {
                return Promise.resolve({
                    data: {
                        matchGroup: "BUYER_NAME", total: 1,
                        accounts: [{ userId: "u1", username: "nguyen.a", fullName: "Nguyen A", roles: ["BUYER"], active: true }],
                    },
                });
            }
            return Promise.resolve({ data: [] });
        });
        await act(async () => { jest.advanceTimersByTime(400); });
        jest.useRealTimers();

        await waitFor(() => expect(pubApi.get).toHaveBeenCalledWith(
            expect.stringContaining("/plan/accounts"),
            expect.objectContaining({ params: expect.objectContaining({ query: "Nguyen" }) })));

        // open the dropdown and pick the option
        fireEvent.mouseDown(combobox);
        const option = await screen.findByText(/Nguyen A/);
        fireEvent.click(option);

        pubApi.post.mockResolvedValue({ data: { data: { setupLink: null } } });
        fireEvent.click(screen.getByRole("button", { name: "Save" }));

        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
            expect.stringContaining("/plan/create"),
            expect.objectContaining({
                account: { mode: "EXISTING", userId: "u1", username: "nguyen.a" },
            })));
        // an existing account has no one-time link to hand off
        expect(screen.queryByText("Password setup link")).not.toBeInTheDocument();
    });

    it("offers explicit new-account creation only after an empty search, and sends NEW", async () => {
        jest.useFakeTimers();
        const combobox = await openNewPlan();
        typeQuery(combobox, "Ghost");

        pubApi.get.mockImplementation((url) => {
            if (url.endsWith("/plan/accounts")) {
                return Promise.resolve({ data: { matchGroup: "NONE", total: 0, accounts: [] } });
            }
            return Promise.resolve({ data: [] });
        });
        await act(async () => { jest.advanceTimersByTime(400); });
        jest.useRealTimers();

        const createBtn = await screen.findByRole("button", { name: "Create a new account" });
        // Save stays disabled until the seller confirms creation
        expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
        fireEvent.click(createBtn);

        pubApi.post.mockResolvedValue({ data: { data: { setupLink: "https://x/buyer-setup?token=abc" } } });
        fireEvent.click(screen.getByRole("button", { name: "Save" }));

        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
            expect.stringContaining("/plan/create"),
            expect.objectContaining({ account: { mode: "NEW", fullName: "Ghost" } })));
        expect(await screen.findByText("Password setup link")).toBeInTheDocument();
    });

    it("keeps a valid selection after blur instead of reporting no match", async () => {
        jest.useFakeTimers();
        const combobox = await openNewPlan();
        typeQuery(combobox, "micro03");
        pubApi.get.mockImplementation((url) => {
            if (url.endsWith("/plan/accounts")) {
                return Promise.resolve({
                    data: {
                        matchGroup: "BUYER_NAME", total: 1,
                        accounts: [{ userId: "u1", username: "micro032", fullName: "micro03", roles: ["BUYER"], active: true }],
                    },
                });
            }
            return Promise.resolve({ data: [] });
        });
        await act(async () => { jest.advanceTimersByTime(400); });
        jest.useRealTimers();

        fireEvent.mouseDown(combobox);
        // the option row shows the username in its caption ("micro032 · Buyer")
        fireEvent.click(await screen.findByText(/micro032/));

        // MUI fires onInputChange(reason 'blur') with the option label on blur;
        // that must not be mistaken for a new search.
        fireEvent.blur(combobox);
        await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeEnabled());

        expect(screen.queryByText("No matching account found.")).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Create a new account" })).not.toBeInTheDocument();
        // the box must show the picked account, not the text that was typed
        expect(combobox).toHaveValue("micro03 — micro032");
        // no second search ran for the literal label
        const accountSearches = pubApi.get.mock.calls.filter((c) => String(c[0]).includes("/plan/accounts"));
        expect(accountSearches.every((c) => c[1].params.query === "micro03")).toBe(true);
    });

    it("names the exact username the plan will be bound to", async () => {
        jest.useFakeTimers();
        const combobox = await openNewPlan();
        typeQuery(combobox, "micro02");
        pubApi.get.mockImplementation((url) => {
            if (url.endsWith("/plan/accounts")) {
                return Promise.resolve({
                    data: {
                        matchGroup: "SELLER_USERNAME", total: 2,
                        accounts: [
                            { userId: "u02", username: "micro02", fullName: "Micro Zero Two", roles: ["SELLER"], active: true },
                            { userId: "u022", username: "micro022", fullName: "micro02", roles: ["BUYER"], active: true },
                        ],
                    },
                });
            }
            return Promise.resolve({ data: [] });
        });
        await act(async () => { jest.advanceTimersByTime(400); });
        jest.useRealTimers();

        fireEvent.mouseDown(combobox);
        // the account named micro02 is offered first, ahead of the look-alike
        const options = await screen.findAllByRole("option");
        expect(options[0]).toHaveTextContent("micro02");

        fireEvent.click(options[0]);

        expect(
            await screen.findByText(
                'This plan will be bound to username "micro02". The buyer must sign in with that exact username.'
            )
        ).toBeInTheDocument();
    });

    it("continues a new plan after the buyer's still-valid plan instead of blocking it", async () => {
        jest.useFakeTimers();
        mockEnvsAndPlans([datePlan({ buyerUsername: "micro032", buyerName: "micro03" })]);
        render(<YogaPlansManager />);
        fireEvent.click(await screen.findByRole("button", { name: "New plan" }));
        const combobox = screen.getByLabelText("Buyer");
        typeQuery(combobox, "micro03");
        pubApi.get.mockImplementation((url) => {
            if (url.endsWith("/plan/accounts")) {
                return Promise.resolve({
                    data: {
                        matchGroup: "BUYER_NAME", total: 1,
                        accounts: [{ userId: "u1", username: "micro032", fullName: "micro03", roles: ["BUYER"], active: true }],
                    },
                });
            }
            return Promise.resolve({ data: [] });
        });
        await act(async () => { jest.advanceTimersByTime(400); });
        jest.useRealTimers();

        fireEvent.mouseDown(combobox);
        fireEvent.click(await screen.findByRole("option", { name: /micro032/ }));

        // running plan ends 04/12/2026, so the new one starts the next day
        expect(
            await screen.findByText("This buyer already has a plan valid until 04/12/2026. The new plan starts on 05/12/2026.")
        ).toBeInTheDocument();
        // multiple plans are allowed, so saving stays available
        expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    });

    it("says the new plan starts today when the buyer's earlier plan expired", async () => {
        jest.useFakeTimers();
        mockEnvsAndPlans([datePlan({
            buyerUsername: "micro032",
            buyerName: "micro03",
            usedDays: 7,
            remainingDays: 0,
            validUntil: "2026-11-27",
            expired: true,
        })]);
        render(<YogaPlansManager />);
        fireEvent.click(await screen.findByRole("button", { name: "New plan" }));
        const combobox = screen.getByLabelText("Buyer");
        typeQuery(combobox, "micro03");
        pubApi.get.mockImplementation((url) => {
            if (url.endsWith("/plan/accounts")) {
                return Promise.resolve({
                    data: {
                        matchGroup: "BUYER_NAME", total: 1,
                        accounts: [{ userId: "u1", username: "micro032", fullName: "micro03", roles: ["BUYER"], active: true }],
                    },
                });
            }
            return Promise.resolve({ data: [] });
        });
        await act(async () => { jest.advanceTimersByTime(400); });
        jest.useRealTimers();

        fireEvent.mouseDown(combobox);
        fireEvent.click(await screen.findByRole("option", { name: /micro032/ }));

        expect(
            await screen.findByText("This buyer's earlier plan has expired, so the new plan starts today.")
        ).toBeInTheDocument();
    });

    it("shows a 409 refusal inside the open dialog instead of behind it", async () => {
        jest.useFakeTimers();
        const combobox = await openNewPlan();
        typeQuery(combobox, "micro03");
        pubApi.get.mockImplementation((url) => {
            if (url.endsWith("/plan/accounts")) {
                return Promise.resolve({
                    data: {
                        matchGroup: "BUYER_NAME", total: 1,
                        accounts: [{ userId: "u1", username: "micro032", fullName: "micro03", roles: ["BUYER"], active: true }],
                    },
                });
            }
            return Promise.resolve({ data: [] });
        });
        await act(async () => { jest.advanceTimersByTime(400); });
        jest.useRealTimers();

        fireEvent.mouseDown(combobox);
        fireEvent.click(await screen.findByText(/micro032/));

        pubApi.post.mockRejectedValue({ response: { status: 409 } });
        fireEvent.click(screen.getByRole("button", { name: "Save" }));

        expect(
            await screen.findByText("This plan conflicts with the current data. Refresh the list and try again.")
        ).toBeInTheDocument();
        // dialog stays open so the seller can correct the input
        expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
    });

    it("treats a failed search as an error, never as grounds to create an account", async () => {
        jest.useFakeTimers();
        const combobox = await openNewPlan();
        typeQuery(combobox, "Broken");

        pubApi.get.mockImplementation((url) => {
            if (url.endsWith("/plan/accounts")) {
                return Promise.reject(new Error("500"));
            }
            return Promise.resolve({ data: [] });
        });
        await act(async () => { jest.advanceTimersByTime(400); });
        jest.useRealTimers();

        expect(await screen.findByText("The account search failed. Try again.")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Create a new account" })).not.toBeInTheDocument();
    });

    it("revokes a prior new-account confirmation when the seller keeps typing", async () => {
        jest.useFakeTimers();
        const combobox = await openNewPlan();
        typeQuery(combobox, "Ghost");
        pubApi.get.mockImplementation((url) => {
            if (url.endsWith("/plan/accounts")) {
                return Promise.resolve({ data: { matchGroup: "NONE", total: 0, accounts: [] } });
            }
            return Promise.resolve({ data: [] });
        });
        await act(async () => { jest.advanceTimersByTime(400); });
        jest.useRealTimers();

        fireEvent.click(await screen.findByRole("button", { name: "Create a new account" }));
        expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();

        // further typing invalidates the consent; Save must go dark again
        jest.useFakeTimers();
        typeQuery(combobox, "Ghosty");
        await act(async () => { jest.advanceTimersByTime(400); });
        jest.useRealTimers();

        expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    });
});
