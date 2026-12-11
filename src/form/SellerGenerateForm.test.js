import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
    activeDate: "2026-11-29 08:00:00",
    endedDate: "2026-11-30 00:00:00",
    planGroup: "PRODUCT",
    displayName: "seller-1",
};

const allowedGate = { allowed: true, remaining: 1, endedDate: "2030-11-30 00:00:00" };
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
    global.URL.createObjectURL = jest.fn(() => "blob:product-media");
    global.URL.revokeObjectURL = jest.fn();
});

describe("SellerGenerateForm plan list", () => {
    // The reported bug: an ended plan sat first in the list and was selected by
    // default, so pressing Next answered "this plan ended" while a running plan
    // was right below it. Each row now says why it cannot pay, and the default
    // selection is a plan that can.
    const ENDED_PLAN = {
        planUserCode: "pu-ended",
        fee: 3000,
        planDay: 1,
        remaining: 1,
        activeDate: "2026-12-03 00:00:00",
        endedDate: "2026-12-04 00:00:00",
        planGroup: "PRODUCT",
        planState: "ACTIVE",
    };
    const RUNNING_PLAN = {
        planUserCode: "pu-running",
        fee: 15000,
        planDay: 7,
        remaining: 2,
        activeDate: "2026-11-25 00:00:00",
        // Far enough out that the fixture stays "running" as wall-clock time
        // advances; the suite intent is a plan that can still pay.
        endedDate: "2030-12-09 00:00:00",
        planGroup: "PRODUCT",
        planState: "ACTIVE",
    };
    const FULL_PLAN = {
        ...RUNNING_PLAN,
        planUserCode: "pu-full",
        remaining: 0,
    };

    it("preselects a plan that can still pay for a link", async () => {
        pubApi.get.mockResolvedValue({ data: { items: [ENDED_PLAN, RUNNING_PLAN] } });
        pubApi.post.mockResolvedValue({ data: allowedGate });

        renderForm();
        await screen.findByText("15,000 VND");
        fireEvent.click(await screen.findByRole("button", { name: "Next" }));

        await screen.findByText("Product link type");
        expect(pubApi.post).toHaveBeenCalledWith(
            expect.stringContaining("/sellerPlan/check"),
            null,
            expect.objectContaining({ params: expect.objectContaining({ planUserCode: "pu-running" }) })
        );
    });

    it("labels every row with the reason it cannot pay", async () => {
        pubApi.get.mockResolvedValue({ data: { items: [ENDED_PLAN, FULL_PLAN] } });
        pubApi.post.mockResolvedValue({ data: allowedGate });

        renderForm();

        expect(await screen.findByText("Expired")).toBeInTheDocument();
        expect(screen.getByText("No links left")).toBeInTheDocument();
        expect(screen.queryByText("Active")).toBeNull();
    });
});

describe("SellerGenerateForm plan gate", () => {
    it("disables the link types the running plan cannot pay for, with the reason", async () => {
        pubApi.post.mockImplementation((_url, _body, config) =>
            Promise.resolve({ data: gateFor(config, { YOGA_BOOKING: wrongGroupGate }) }));

        renderForm();
        // The step-1 row shows the plan's own window, start included, in the
        // project's DD/MM/YYYY HH:mm display format: the seller picks a plan
        // knowing when it began, not only when it ends.
        expect(await screen.findByText(/Valid from: 29\/11\/2026 08:00/)).toBeInTheDocument();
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

        expect(await screen.findByText(/every slot is currently occupied/)).toBeInTheDocument();
        const urls = pubApi.post.mock.calls.map((call) => call[0]);
        expect(urls).not.toContain("/api/generator/createSaleEnvironment");
    });

    it("uploads the video and creates the product by reference", async () => {
        pubApi.post.mockImplementation((url) => {
            if (url.includes("generateRequestId")) {
                return Promise.resolve({ data: { requestUuid: "req-1" } });
            }
            if (url.includes("createSaleEnvironment")) {
                return Promise.resolve({ data: { urlString: "/p/1" } });
            }
            if (url.includes("product-media/uploads")) {
                return Promise.resolve({
                    data: { assetId: "asset-video", mediaType: "VIDEO", url: "/m/asset-video" },
                });
            }
            return Promise.resolve({ data: allowedGate });
        });

        renderForm();
        await goToStep2();
        fireEvent.change(screen.getByLabelText("Product Name"), {
            target: { value: "Cha bo Hue" },
        });
        fireEvent.change(screen.getByLabelText("Description"), {
            target: { value: "Slow-cooked beef broth" },
        });
        const videoInput = screen.getByLabelText("Add one video");
        fireEvent.change(videoInput, {
            target: {
                files: [new File(["video"], "clip.mp4", { type: "video/mp4" })],
            },
        });
        fireEvent.click(screen.getByRole("button", { name: "Submit" }));

        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
            "/api/generator/createSaleEnvironment",
            expect.objectContaining({
                productRequest: expect.objectContaining({
                    productName: "Cha bo Hue",
                    description: "Slow-cooked beef broth",
                    // The bytes went to the upload endpoint, so the JSON names
                    // the stored file instead of carrying it.
                    media: [{ attachmentId: "asset-video", mediaType: "VIDEO" }],
                }),
            })
        ));

        const upload = pubApi.post.mock.calls
            .find(([url]) => url.includes("product-media/uploads"));
        expect(upload[2].params).toEqual({ requestUuid: "req-1" });
        expect(upload[1]).toBeInstanceOf(FormData);
    });

    /**
     * The plan picked in step 1 is the plan that pays: every gate question and
     * the creation itself must name it, so the slot that comes back when the
     * link ends returns to exactly the row the seller chose.
     */
    it("spends the plan the seller picked and names it in every call", async () => {
        pubApi.post.mockImplementation((url) => {
            if (url.includes("generateRequestId")) {
                return Promise.resolve({ data: { requestUuid: "req-1" } });
            }
            if (url.includes("createSaleEnvironment")) {
                return Promise.resolve({ data: { urlString: "/p/1" } });
            }
            return Promise.resolve({ data: allowedGate });
        });

        renderForm();
        await goToStep2();
        fireEvent.click(screen.getByRole("button", { name: "Submit" }));

        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
            "/api/generator/createSaleEnvironment",
            expect.objectContaining({ planUserCode: "pu-1" })
        ));
        const checkCalls = pubApi.post.mock.calls.filter((call) => call[0] === "/api/v1/sellerPlan/check");
        expect(checkCalls.length).toBeGreaterThanOrEqual(2);
        checkCalls.forEach((call) =>
            expect(call[2]?.params).toEqual(expect.objectContaining({ planUserCode: "pu-1" })));
    });

    it("localizes the backend expired-plan reason instead of showing its English message", async () => {
        const expiredGate = {
            allowed: false,
            reason: "EXPIRED",
            message: "The selected plan ended on 2026-12-01 00:00:00. You cannot create more product links.",
            endedDate: "2026-12-01 00:00:00",
        };
        pubApi.post.mockImplementation((url, _body, config) => {
            if (url === "/api/v1/sellerPlan/check" && config?.params?.planUserCode) {
                return Promise.resolve({ data: expiredGate });
            }
            return Promise.resolve({ data: allowedGate });
        });

        renderForm();
        await screen.findByText("3,000 VND");
        fireEvent.click(screen.getByRole("button", { name: "Next" }));

        expect(await screen.findByText(
            /The selected plan ended on 2026-12-01/
        )).toBeInTheDocument();
        expect(screen.queryByText(expiredGate.message)).not.toBeInTheDocument();
    });

    it("renders the expired-plan reason in Vietnamese", async () => {
        await act(async () => {
            await i18n.changeLanguage("vi");
        });
        try {
            pubApi.post.mockImplementation((url, _body, config) => {
                if (url === "/api/v1/sellerPlan/check" && config?.params?.planUserCode) {
                    return Promise.resolve({
                        data: {
                            allowed: false,
                            reason: "EXPIRED",
                            message: "The selected plan ended on 2026-12-01 00:00:00.",
                            endedDate: "2026-12-01 00:00:00",
                        },
                    });
                }
                return Promise.resolve({ data: allowedGate });
            });

            renderForm();
            await screen.findByText("3,000 VND");
            fireEvent.click(screen.getByRole("button", { name: "Tiếp theo" }));

            expect(await screen.findByText(
                /Gói đã chọn kết thúc vào 2026-12-01/
            )).toBeInTheDocument();
        } finally {
            await act(async () => {
                await i18n.changeLanguage("en");
            });
        }
    });

    it("localizes the backend not-started reason instead of showing its English message", async () => {
        pubApi.post.mockImplementation((url, _body, config) => {
            if (url === "/api/v1/sellerPlan/check" && config?.params?.planUserCode) {
                return Promise.resolve({
                    data: {
                        allowed: false,
                        reason: "NOT_STARTED",
                        message: "The selected plan starts on 2026-12-05 08:00:00.",
                        activeDate: "2026-12-05 08:00:00",
                    },
                });
            }
            return Promise.resolve({ data: allowedGate });
        });

        renderForm();
        await screen.findByText("3,000 VND");
        fireEvent.click(screen.getByRole("button", { name: "Next" }));

        expect(await screen.findByText(
            /The selected plan starts on 2026-12-05/
        )).toBeInTheDocument();
    });
});
