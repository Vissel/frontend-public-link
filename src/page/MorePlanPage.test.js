import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "../i18n";
import { pubApi } from "../api";
import PickerProvider from "../components/PickerProvider";
import MorePlanPage from "./MorePlanPage";

jest.mock("../api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
}));

const mockNavigate = jest.fn();
// Replaced wholesale rather than spread over requireActual: this page only needs
// useNavigate, and loading the real package drags in the react-router/dom
// subpath export, which Jest's resolver cannot reach in react-router-dom 7.
jest.mock("react-router-dom", () => ({
    useNavigate: () => mockNavigate,
}));

jest.mock("../AuthContext", () => ({
    useAuth: () => ({ userRole: "seller", username: "seller-1" }),
}));

jest.mock("../components/PaymentInfoPanel", () => () => null);

/**
 * The conversion tab is the one place where a seller can be about to lose money
 * without paying anything, so its arithmetic, its warning text and its
 * no-payment navigation are pinned here rather than trusted to a manual pass.
 */

const PRODUCT_15K = { planUserCode: "pu-15", fee: 15000, planDay: 7, envQuota: 1, usedCount: 0, planState: "ACTIVE", planGroup: "BOOKING", extendDays: null, convertsPlanUserCode: null };
const DEARER_35K = { planCode: "p-35", fee: 35000, planDay: 30, envCount: 5, planGroup: "BOOKING" };
const CHEAPER_5K = { planCode: "p-5", fee: 5000, planDay: 1, envCount: 1, planGroup: "BOOKING" };
const SAME_PRICE = { planCode: "p-same", fee: 15000, planDay: 14, envCount: 1, planGroup: "BOOKING" };

const moreState = (activePlans) => ({
    data: {
        state: "READY",
        planPurpose: "BOOKING",
        remainingQuota: 1,
        coverageEndDate: "2026-12-04",
        contactEmail: "s@example.com",
        activePlans,
        pendingPayment: null,
    },
});

const renderPage = () =>
    render(
        <PickerProvider>
            <MorePlanPage />
        </PickerProvider>
    );

const openConvertTab = async () => {
    renderPage();
    await waitFor(() => expect(pubApi.get).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole("tab", { name: "Convert plan" }));
};

const sourcePicker = () => screen.getByRole("combobox", { name: /plan to convert/i });

/**
 * A MUI select is a combobox plus a lazily rendered popup, and it opens on
 * mouseDown rather than click, so the running plan is chosen the way a person
 * chooses it: open it, then click the option.
 */
const chooseSource = async (optionName) => {
    fireEvent.mouseDown(sourcePicker());
    fireEvent.click(await screen.findByRole("option", { name: optionName }));
    // The target fetch resolves after the click; waiting for its spinner to clear
    // keeps that state update inside act instead of after the test moved on.
    await waitFor(() => expect(screen.queryByText("Loading...")).toBeNull());
};

/** Choose the catalog plan to move onto by its card price. */
const pickTarget = async (targetPriceText) => {
    await screen.findByText(targetPriceText);
    fireEvent.click(screen.getByText(targetPriceText));
};

const chooseSourceAndTarget = async (optionName, targetPriceText) => {
    await chooseSource(optionName);
    await pickTarget(targetPriceText);
};

beforeAll(async () => {
    // The project's default language is Vietnamese; these assertions read English.
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    jest.clearAllMocks();
    pubApi.get.mockResolvedValue({ data: { items: [DEARER_35K, CHEAPER_5K, SAME_PRICE] } });
});

describe("MorePlanPage convert tab", () => {
    it("offers only real running plans as a conversion source", async () => {
        const extension = { ...PRODUCT_15K, planUserCode: "pu-ext", extendDays: 5 };
        const spentOrder = { ...PRODUCT_15K, planUserCode: "pu-conv", convertsPlanUserCode: "pu-15" };
        pubApi.get.mockImplementation((url) =>
            Promise.resolve(url.includes("moreState") ? moreState([PRODUCT_15K, extension, spentOrder]) : { data: { items: [DEARER_35K] } }));

        await openConvertTab();
        fireEvent.mouseDown(sourcePicker());

        const options = await screen.findAllByRole("option");
        // Order rows are already spent money; converting one would double-bill.
        expect(options).toHaveLength(1);
        expect(options[0]).toHaveTextContent(/15,000 VND/);
    });

    it("shows the difference and opens an order when the new plan is dearer", async () => {
        pubApi.get.mockImplementation((url) =>
            Promise.resolve(url.includes("moreState") ? moreState([PRODUCT_15K]) : { data: { items: [DEARER_35K, CHEAPER_5K] } }));
        pubApi.post.mockResolvedValue({
            data: {
                state: "WAITING_TRANSFER",
                planPurpose: "BOOKING",
                activePlans: [PRODUCT_15K],
                conversionOutcome: { result: "ORDER_CREATED", feeDelta: 20000 },
                pendingPayment: { status: "CREATE", paymentToken: "tok" },
            },
        });

        await openConvertTab();
        await chooseSourceAndTarget(/15,000 VND/, "35,000 VND");

        expect(await screen.findByText(/You pay 20,000 VND more/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Create my order for the difference" }));

        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith("/api/v1/sellerPlan/convert", {
            planUserCode: "pu-15",
            targetPlanCode: "p-35",
        }));
        expect(mockNavigate).not.toHaveBeenCalled();
    });

    /**
     * The message the request specifically asked to be concrete: a downgrade
     * still happens, and the difference is gone.
     */
    it("warns in plain words that a cheaper target loses the difference", async () => {
        pubApi.get.mockImplementation((url) =>
            Promise.resolve(url.includes("moreState") ? moreState([PRODUCT_15K]) : { data: { items: [DEARER_35K, CHEAPER_5K] } }));

        await openConvertTab();
        await chooseSourceAndTarget(/15,000 VND/, "5,000 VND");

        // 15,000 running plan onto a 5,000 target: the whole 10,000 is forfeited.
        expect(await screen.findByText(/10,000 VND difference is LOST/)).toBeInTheDocument();
        // Accepting has to be an effort, so the button says what is being agreed to.
        expect(screen.getByRole("button", { name: /difference is lost — convert anyway/ })).toBeInTheDocument();
        expect(screen.queryByText(/You pay .* more/)).toBeNull();
    });

    it("treats an equal price as nothing owed, without inventing an amount", async () => {
        pubApi.get.mockImplementation((url) =>
            Promise.resolve(url.includes("moreState") ? moreState([PRODUCT_15K]) : { data: { items: [SAME_PRICE] } }));

        await openConvertTab();
        await chooseSourceAndTarget(/7 day/, "15,000 VND");

        expect(await screen.findByText(/costs the same, so nothing is charged/)).toBeInTheDocument();
    });

    it("sends nothing until the seller accepts a loss", async () => {
        pubApi.get.mockImplementation((url) =>
            Promise.resolve(url.includes("moreState") ? moreState([PRODUCT_15K]) : { data: { items: [CHEAPER_5K] } }));

        await openConvertTab();
        await chooseSourceAndTarget(/15,000 VND/, "5,000 VND");

        expect(pubApi.post).not.toHaveBeenCalled();
    });

    it("navigates home without a payment when nothing is owed", async () => {
        pubApi.get.mockImplementation((url) =>
            Promise.resolve(url.includes("moreState") ? moreState([PRODUCT_15K]) : { data: { items: [CHEAPER_5K] } }));
        pubApi.post.mockResolvedValue({
            data: {
                state: "READY",
                planPurpose: "BOOKING",
                activePlans: [{ ...PRODUCT_15K, planDay: 1, envQuota: 1 }],
                conversionOutcome: {
                    result: "NO_PAYMENT",
                    feeDelta: -10000,
                    targetPlanDay: 1,
                    targetEnvCount: 1,
                },
                pendingPayment: null,
            },
        });

        await openConvertTab();
        await chooseSourceAndTarget(/15,000 VND/, "5,000 VND");
        fireEvent.click(screen.getByRole("button", { name: /difference is lost — convert anyway/ }));

        // A conversion is not something to retry, so no order may be created.
        await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/home", expect.objectContaining({
            state: expect.objectContaining({ planConverted: expect.objectContaining({ result: "NO_PAYMENT" }) }),
        })));
        expect(pubApi.post).toHaveBeenCalledTimes(1);
    });

    it("shows an empty target list instead of a dead picker", async () => {
        pubApi.get.mockImplementation((url) =>
            Promise.resolve(url.includes("moreState") ? moreState([PRODUCT_15K]) : { data: { items: [] } }));

        await openConvertTab();
        await chooseSource(/15,000 VND/);

        expect(await screen.findByText(/No other plan of this kind is on sale/)).toBeInTheDocument();
    });

    /**
     * The backend refuses a conversion onto a 0 fee plan, so offering one here
     * would only produce an error after the seller committed to the choice.
     */
    it("never offers the free plan as a conversion target", async () => {
        const freeTarget = { planCode: "p-free", fee: 0, planDay: 1, envCount: 1, planGroup: "BOOKING" };
        pubApi.get.mockImplementation((url) =>
            Promise.resolve(url.includes("moreState")
                ? moreState([PRODUCT_15K])
                : { data: { items: [freeTarget] } }));

        await openConvertTab();
        await chooseSource(/15,000 VND/);

        expect(await screen.findByText(/cannot move onto the free plan/i)).toBeInTheDocument();
        expect(screen.queryByText("0 VND")).toBeNull();
    });

    /**
     * The start of the plan being bought is part of the choice: the card opens
     * the window popup, and only the window the seller confirmed is bought.
     */
    it("buys from the window the seller confirmed on the buy tab", async () => {
        const catalogPlan = { planCode: "p-15", fee: 15000, planDay: 7, envCount: 1, planGroup: "BOOKING" };
        pubApi.get.mockImplementation((url) =>
            Promise.resolve(url.includes("moreState")
                ? moreState([])
                : { data: { items: [catalogPlan] } }));
        pubApi.post.mockImplementation((url) => {
            if (url.includes("sellerPlan/window")) {
                return Promise.resolve({
                    data: { startAt: "2030-01-10T09:00", endAt: "2030-01-17T09:00", planDay: 7 },
                });
            }
            return Promise.resolve({
                data: {
                    state: "WAITING_TRANSFER",
                    planPurpose: "BOOKING",
                    remainingQuota: 0,
                    activePlans: [],
                    pendingPayment: null,
                },
            });
        });

        renderPage();
        fireEvent.click(await screen.findByText("15,000 VND"));

        expect(await screen.findByText(/When should the 15,000 VND plan start/)).toBeInTheDocument();
        await screen.findByDisplayValue("10/01/2030 09:00");
        fireEvent.click(screen.getByRole("button", { name: "Update" }));
        fireEvent.click(screen.getByRole("button", { name: /Continue to payment/i }));

        await waitFor(() =>
            expect(pubApi.post).toHaveBeenCalledWith("/api/v1/sellerPlan/buyMore", {
                planCode: "p-15",
                startAt: "2030-01-10T09:00",
            })
        );
    });

    it("greys the free plan out on the buy tab once the account used it", async () => {
        const freePlan = { planCode: "p-free", fee: 0, planDay: 1, envCount: 1, planGroup: "BOOKING" };
        pubApi.get.mockImplementation((url) => {
            if (url.includes("moreState")) {
                return Promise.resolve({ data: { ...moreState([PRODUCT_15K]).data, freePlanUsed: true } });
            }
            return Promise.resolve({ data: { items: [freePlan] } });
        });

        renderPage();

        expect(await screen.findByText("Free plan already used")).toBeInTheDocument();
        const freeCard = screen.getAllByRole("button").find((b) => b.textContent?.includes("0 VND"));
        expect(freeCard).toBeDisabled();
        expect(pubApi.post).not.toHaveBeenCalled();
    });

    /**
     * The catalog is two price lists and the backend sells either of them here,
     * so hiding the other group would leave a seller who now also runs booking
     * links with no way to buy them without asking an admin.
     */
    it("shows both price lists as separated sections, own group first", async () => {
        const productPlan = { planCode: "p-prod", fee: 20000, planDay: 7, envCount: 1, planGroup: "PRODUCT" };
        const bookingPlan = { planCode: "p-book", fee: 25000, planDay: 14, envCount: 3, planGroup: "BOOKING" };
        pubApi.get.mockImplementation((url) =>
            Promise.resolve(url.includes("moreState")
                ? moreState([])
                : { data: { items: [productPlan, bookingPlan] } }));
        pubApi.post.mockImplementation((url) =>
            url.includes("sellerPlan/window")
                ? Promise.resolve({ data: { startAt: "2030-01-10T09:00", endAt: "2030-01-17T09:00", planDay: 7 } })
                : Promise.resolve({ data: {} }));

        renderPage();

        // The account's purpose is BOOKING, so its list leads and the product
        // list follows as its own labelled section.
        const ownGroup = await screen.findByText("Yoga & badminton booking");
        const otherGroup = await screen.findByText("Normal product links");
        expect(ownGroup.compareDocumentPosition(otherGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        // A card in the OTHER group is buyable too: it opens the window popup.
        fireEvent.click(screen.getByText("20,000 VND"));
        expect(await screen.findByText(/When should the 20,000 VND plan start/)).toBeInTheDocument();
    });
});

describe("MorePlanPage pending order", () => {
    const ready = () => ({
        ...moreState([PRODUCT_15K]).data,
        state: "READY",
        pendingPayment: null,
        remainingQuota: 1,
    });
    const pendingState = {
        state: "WAITING_CONFIRM",
        planPurpose: "BOOKING",
        remainingQuota: 0,
        coverageEndDate: "2026-12-16",
        contactEmail: "s@example.com",
        activePlans: [PRODUCT_15K],
        pendingPayment: {
            paymentCode: "pay-open",
            status: "WAITING_CONFIRM",
            paymentToken: "tok",
            fee: 20000,
            planDay: 14,
            envCount: 1,
        },
    };

    const stubPending = () => {
        pubApi.get.mockImplementation((url) =>
            Promise.resolve(url.includes("moreState")
                ? { data: pendingState }
                : { data: { items: [DEARER_35K] } }));
    };

    /**
     * An order left waiting for the admin used to hide every tab and block the
     * catalogue with no way out. Cancelling it has to bring the buy UI straight
     * back, and must not pretend the payment was settled.
     */
    it("offers cancel and returns to the buy tab without a paid banner", async () => {
        stubPending();
        pubApi.post.mockResolvedValue({ data: ready() });
        renderPage();

        expect(await screen.findByRole("button", { name: "Cancel pending order" })).toBeInTheDocument();
        expect(screen.queryByRole("tab", { name: "Buy another plan" })).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: "Cancel pending order" }));
        expect(await screen.findByText("Cancel the order waiting for payment?")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Cancel order" }));

        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
            "/api/v1/sellerPlan/cancelPending",
            { paymentCode: "pay-open" }
        ));
        expect(await screen.findByRole("tab", { name: "Buy another plan" })).toBeInTheDocument();
        expect(screen.queryByText("Payment received. Your new plan is running.")).toBeNull();
    });

    it("keeps the dialog open with the server reason when cancelling fails", async () => {
        stubPending();
        pubApi.post.mockRejectedValue({
            response: {
                status: 409,
                data: { message: "This order is no longer waiting for payment. Please reload the page." },
            },
        });
        renderPage();

        fireEvent.click(await screen.findByRole("button", { name: "Cancel pending order" }));
        fireEvent.click(await screen.findByRole("button", { name: "Cancel order" }));

        expect(await screen.findByText(/no longer waiting for payment/)).toBeInTheDocument();
        expect(screen.getByText("Cancel the order waiting for payment?")).toBeInTheDocument();
    });
});
