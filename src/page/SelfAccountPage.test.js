import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "../i18n";
import { pubApi } from "../api";
import SelfAccountPage from "./SelfAccountPage";

jest.mock("../api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
}));

jest.mock("../AuthContext", () => ({
    useAuth: () => ({ userRole: "BUYER" }),
}));

// The seller-only block is covered by its own suite; this page test only
// needs to know it is not rendered for a buyer. The plans and the yoga plans
// manager moved to the Manage page, so this page no longer mounts them.
jest.mock("../components/TransferInfoManager", () => () => null);

/**
 * The account section of /self: the login name is fixed, the role is not
 * repeated on screen, and an email is validated the same way the server
 * validates it - the field explains a bad address and the save stays out of
 * reach until it is right.
 */

const profile = (overrides = {}) => ({
    username: "micro01",
    name: "Micro One",
    email: "",
    role: "BUYER",
    emailLocked: false,
    ...overrides,
});

const stubLoad = (nextProfile) => {
    pubApi.get.mockImplementation((url) => {
        if (url.endsWith("/self")) return Promise.resolve({ data: nextProfile });
        return Promise.resolve({ data: [] });
    });
    pubApi.post.mockResolvedValue({ data: nextProfile });
};

const saveButton = () => screen.getByRole("button", { name: "Save changes" });

/** The account block's heading, which is itself the expand/collapse control. */
const accountToggle = () => screen.getByRole("button", { name: /Account information/ });

/** Render and wait until the loaded profile has actually reached the fields. */
const renderLoaded = async (nextProfile) => {
    stubLoad(nextProfile);
    render(<SelfAccountPage />);
    // collapsed by default like the password card, so open it first
    fireEvent.click(await screen.findByRole("button", { name: /Account information/ }));
    await screen.findByDisplayValue(nextProfile.name);
};

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => jest.clearAllMocks());

describe("SelfAccountPage account section", () => {
    it("keeps the account block collapsed until its heading is clicked", async () => {
        stubLoad(profile());
        render(<SelfAccountPage />);

        const toggle = await screen.findByRole("button", { name: /Account information/ });
        expect(toggle).toHaveAttribute("aria-expanded", "false");
        expect(screen.getByText("Open this section to see and edit your account details.")).toBeInTheDocument();
        expect(screen.queryByLabelText("Username")).not.toBeInTheDocument();

        fireEvent.click(toggle);

        expect(await screen.findByLabelText("Username")).toBeInTheDocument();
        expect(accountToggle()).toHaveAttribute("aria-expanded", "true");

        fireEvent.click(accountToggle());
        await waitFor(() => expect(screen.queryByLabelText("Username")).not.toBeInTheDocument());
    });

    it("shows a fixed login name and no role field", async () => {
        await renderLoaded(profile());

        const username = screen.getByLabelText("Username");
        expect(username).toBeDisabled();
        expect(username).toHaveValue("micro01");

        expect(screen.queryByLabelText("Role")).not.toBeInTheDocument();
        expect(screen.queryByText("BUYER")).not.toBeInTheDocument();
    });

    it("flags an invalid email and keeps saving out of reach", async () => {
        await renderLoaded(profile());

        fireEvent.change(screen.getByLabelText("Email"), { target: { value: "micro@@example" } });

        await screen.findByText("Please enter a valid email address.");
        expect(saveButton()).toBeDisabled();
        expect(pubApi.post).not.toHaveBeenCalled();
    });

    it("flags a dot before the at sign the same way the server does", async () => {
        await renderLoaded(profile());

        fireEvent.change(screen.getByLabelText("Email"), { target: { value: "micro.@example.com" } });

        await screen.findByText("Please enter a valid email address.");
        expect(saveButton()).toBeDisabled();
    });

    it("saves a well formed email", async () => {
        await renderLoaded(profile());

        fireEvent.change(screen.getByLabelText("Email"), { target: { value: "micro@example.com" } });
        expect(saveButton()).toBeEnabled();

        fireEvent.click(saveButton());
        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
            expect.stringContaining("/profile"),
            { name: "Micro One", email: "micro@example.com" }
        ));
    });

    it("no longer lists the plans that moved to the Manage page", async () => {
        await renderLoaded(profile());

        expect(screen.queryByText("My payment packages")).not.toBeInTheDocument();
        expect(screen.queryByText("Yoga payment plans")).not.toBeInTheDocument();
    });

    it("presents an already set email as read-only", async () => {
        await renderLoaded(profile({ email: "micro@example.com", emailLocked: true }));

        const email = screen.getByLabelText("Email");
        expect(email).toBeDisabled();
        expect(email).toHaveValue("micro@example.com");
        expect(screen.getByText("Email is set and cannot be changed.")).toBeInTheDocument();
    });
});
