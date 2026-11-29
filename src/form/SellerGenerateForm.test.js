import { fireEvent, render, screen } from "@testing-library/react";
import i18n from "../i18n";
import { pubApi } from "../api";
import PickerProvider from "../components/PickerProvider";
import SellerGenerateForm from "./SellerGenerateForm";

jest.mock("../api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
}));

jest.mock("../AuthContext", () => ({
    useAuth: () => ({ username: "seller-1", logout: jest.fn() }),
}));

/**
 * The group gate used to answer a refusal with silence: the submit-time check
 * stored its verdict in a notice only step 1 renders, so a seller holding a
 * product plan could fill a whole yoga calendar and never learn why nothing
 * happened. These tests pin the visible half: disabled types with a written
 * reason, and an error the seller can actually read.
 */

const PRODUCT_PLAN = {
    planUserCode: "pu-1",
    fee: 3000,
    planDay: 1,
    remaining: 1,
    endedDate: "2026-11-30 00:00:00",
    planGroup: "PRODUCT",
    displayName: "seller-1",
};

const allowedGate = { allowed: true, remaining: 1, endedDate: "2026-11-30 00:00:00" };
const wrongGroupGate = {
    allowed: false,
    reason: "WRONG_GROUP",
    message: "Your running plan pays for PRODUCT links, not for BOOKING ones.",
};

const renderForm = () =>
    render(
        <PickerProvider>
            <SellerGenerateForm open onClose={jest.fn()} onSuccess={jest.fn()} />
        </PickerProvider>
    );

/** Pass the plan list and the quota gate to reach the product detail step. */
const goToStep2 = async () => {
    // Next stays disabled until the plan list arrives; clicking earlier is a
    // click on a disabled button, which is silently nothing.
    await screen.findByText("3,000 VND");
    fireEvent.click(await screen.findByRole("button", { name: "Next" }));
    await screen.findByText("Product link type");
};

/** The gate answer for a check call, read from its productType parameter. */
const gateFor = (config, gatesByType) => {
    const productType = config?.params?.productType;
    if (!productType) return allowedGate;
    return gatesByType[productType] || allowedGate;
};

beforeAll(async () => {
    // The project's default language is Vietnamese; these assertions read English.
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    jest.clearAllMocks();
    pubApi.get.mockResolvedValue({ data: { items: [PRODUCT_PLAN] } });
});

describe("SellerGenerateForm plan gate", () => {
    it("disables the link types the running plan cannot pay for, with the reason", async () => {
        pubApi.post.mockImplementation((_url, _body, config) =>
            Promise.resolve({ data: gateFor(config, { YOGA_BOOKING: wrongGroupGate }) }));

        renderForm();
        await goToStep2();

        expect(screen.getByRole("button", { name: "Yoga booking" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Badminton court booking" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Standard order" })).toBeEnabled();
        // The reason is written under the toggle, not swallowed.
        expect(await screen.findByText(/does not cover Yoga & badminton booking links/)).toBeInTheDocument();
    });

    it("moves the selection off a type the plan cannot pay for", async () => {
        pubApi.post.mockImplementation((_url, _body, config) =>
            Promise.resolve({ data: gateFor(config, { STANDARD: wrongGroupGate }) }));

        renderForm();
        await goToStep2();

        expect(screen.getByRole("button", { name: "Standard order" })).toBeDisabled();
        // The form opens on STANDARD and must not stay on a disabled toggle:
        // the yoga hint caption proves the selection moved to a payable type.
        expect(await screen.findByText("You schedule weekly classes on a calendar; buyers book slots.")).toBeInTheDocument();
    });

    it("shows the refusal as an error when the gate changes mid-wizard", async () => {
        let quotaGone = false;
        pubApi.post.mockImplementation((_url, _body, config) => {
            if (quotaGone && config?.params?.productType) {
                return Promise.resolve({
                    data: { allowed: false, reason: "QUOTA_EXHAUSTED", message: "No slot left." },
                });
            }
            return Promise.resolve({ data: allowedGate });
        });

        renderForm();
        await goToStep2();
        // The last slot disappears between the step-1 probe and the submit.
        quotaGone = true;

        fireEvent.click(screen.getByRole("button", { name: "Submit" }));

        expect(await screen.findByText(/payment plan has ended or has no slot left/)).toBeInTheDocument();
        const urls = pubApi.post.mock.calls.map((call) => call[0]);
        expect(urls).not.toContain("/api/generator/createSaleEnvironment");
    });
});
