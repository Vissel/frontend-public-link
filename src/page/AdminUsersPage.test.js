import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import i18n from "../i18n";
import AdminUsersPage from "../page/AdminUsersPage";
import {
    addAccountRole,
    fetchAccountPage,
    fetchGrantableRoles,
    removeAccount,
    revokeAccountRole,
    setAccountActive,
} from "../api/userManageApi";

jest.mock("../api", () => ({
    // The dialogs this page mounts import the axios client; axios ships ESM only, which
    // Jest cannot parse, so the client is stubbed at the module boundary.
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
}));

jest.mock("../api/userManageApi", () => ({
    // Bare mocks: an implementation supplied inside a hoisted factory has resolved to
    // undefined at call time in this repo, which silently drove components down their
    // error branch and looked like a state bug.
    fetchAccountPage: jest.fn(),
    fetchGrantableRoles: jest.fn(),
    addAccountRole: jest.fn(),
    revokeAccountRole: jest.fn(),
    setAccountActive: jest.fn(),
    updateAccount: jest.fn(),
    removeAccount: jest.fn(),
    // A factory replaces the whole module, so an export left out becomes undefined
    // rather than staying real. describeAccountError comes from the actual module
    // because mapping the server's refusal text onto the dialog is itself under test.
    describeAccountError: jest.requireActual("../api/userManageApi").describeAccountError,
}));

const GRANTABLE = ["Admin", "Badminton_Admin", "SELLER", "BUYER", "WRITER"];

const user01 = {
    username: "user01",
    name: "User One",
    email: "user01@example.com",
    roles: ["SELLER", "WRITER"],
    primaryRole: "SELLER",
    active: true,
    mustChangePassword: false,
    businessType: "SELLER",
    hasBusinessRow: true,
};

const pageOf = (...rows) => ({ total: rows.length, listUser: rows });

const refusal = (status, message) => {
    const error = new Error(message);
    error.response = { status, data: { errorMessage: message } };
    return error;
};

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    jest.clearAllMocks();
    fetchGrantableRoles.mockResolvedValue(GRANTABLE);
    fetchAccountPage.mockResolvedValue(pageOf(user01));
});

const openRoleDialog = async () => {
    // Wait for the row to exist first: the accounts load is async, and querying the
    // action button before it resolves fails for a reason that has nothing to do with
    // the behaviour under test.
    const row = await screen.findByRole("row", { name: /user01/ });
    fireEvent.click(within(row).getByRole("button", { name: /Actions for user01/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Add \/ revoke roles/ }));
};

describe("AdminUsersPage", () => {
    it("shows every role of a seller who is also a writer", async () => {
        render(<AdminUsersPage />);

        const row = await screen.findByRole("row", { name: /user01/ });
        expect(within(row).getByText("Seller")).toBeInTheDocument();
        expect(within(row).getByText("Writer")).toBeInTheDocument();
    });

    it("asks the list endpoint for accounts, not for the legacy user table", async () => {
        render(<AdminUsersPage />);

        await waitFor(() => expect(fetchAccountPage).toHaveBeenCalled());
        expect(fetchAccountPage).toHaveBeenCalledWith(
            expect.objectContaining({
                page: 0,
                size: 10,
                filters: expect.objectContaining({ role: null, active: null }),
            })
        );
    });

    it("renders an em-dash rather than a blank cell when a value is missing", async () => {
        fetchAccountPage.mockResolvedValue(
            pageOf({ ...user01, email: null, name: null, roles: [] })
        );

        render(<AdminUsersPage />);

        await screen.findByText("user01");
        const row = screen.getByRole("row", { name: /user01/ });
        expect(within(row).getAllByText("\u2014").length).toBeGreaterThanOrEqual(2);
    });

    // ---------------------------------------------------------------- roles

    it("adds writer without losing seller, and re-renders both", async () => {
        const alone = { ...user01, roles: ["SELLER"] };
        fetchAccountPage.mockResolvedValue(pageOf(alone));
        addAccountRole.mockResolvedValue({ ...alone, roles: ["SELLER", "WRITER"] });

        render(<AdminUsersPage />);
        await screen.findByText("Seller");
        expect(screen.queryByText("Writer")).not.toBeInTheDocument();

        await openRoleDialog();
        const dialog = await screen.findByRole("dialog");
        const select = within(dialog).getByLabelText(/Select a role/);
        fireEvent.mouseDown(select);
        fireEvent.click(await screen.findByRole("option", { name: "Writer" }));
        fireEvent.click(within(dialog).getByRole("button", { name: "Add role" }));

        await waitFor(() => expect(addAccountRole).toHaveBeenCalledWith("user01", "WRITER"));
        await waitFor(() => expect(within(dialog).getByText("Writer")).toBeInTheDocument());
        // The row behind it shows both as well, so the admin never has to reopen.
        // The table repaint is a second update after the dialog's; asserting it
        // synchronously raced the repaint and failed only under full-suite load.
        await waitFor(() =>
            expect(screen.getAllByText("Seller").length).toBeGreaterThanOrEqual(2)
        );
    });

    /**
     * The heart of the requirement: revoking one role must leave the other visible and
     * usable. A set-the-whole-roles endpoint would make this the place a seller silently
     * stops being a seller.
     */
    it("revokes writer and keeps seller in place", async () => {
        revokeAccountRole.mockResolvedValue({ ...user01, roles: ["SELLER"] });

        render(<AdminUsersPage />);
        await openRoleDialog();

        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByLabelText("Remove Writer"));

        await waitFor(() => expect(revokeAccountRole).toHaveBeenCalledWith("user01", "WRITER"));
        await waitFor(() => expect(within(dialog).getByText("Seller")).toBeInTheDocument());
        expect(within(dialog).queryByText("Writer")).not.toBeInTheDocument();
    });

    it("does not offer a role the account already holds", async () => {
        // A seller without writer: Writer must be offered, Seller must not.
        fetchAccountPage.mockResolvedValue(pageOf({ ...user01, roles: ["SELLER"] }));

        render(<AdminUsersPage />);
        await openRoleDialog();

        const dialog = await screen.findByRole("dialog");
        fireEvent.mouseDown(within(dialog).getByLabelText(/Select a role/));
        const options = await screen.findAllByRole("option");

        const labels = options.map((option) => option.textContent);
        expect(labels).toContain("Writer");
        expect(labels).not.toContain("Seller");
        // A granted Admin is still offered, because it is genuinely not held here.
        expect(labels).toContain("Administrator");
    });

    /**
     * A refusal has a reason the admin can act on ("last active administrator"), so it
     * must be shown verbatim and the chips must NOT move - an optimistic removal would
     * leave the screen claiming a role the account still has.
     */
    it("keeps both chips and shows the server reason when a revoke is refused", async () => {
        revokeAccountRole.mockRejectedValue(
            refusal(409, "This is the last active administrator. Promote another account first.")
        );

        render(<AdminUsersPage />);
        await openRoleDialog();

        const dialog = await screen.findByRole("dialog");
        fireEvent.click(within(dialog).getByLabelText("Remove Writer"));

        await waitFor(() =>
            expect(
                within(dialog).getByText(
                    "This is the last active administrator. Promote another account first."
                )
            ).toBeInTheDocument()
        );
        expect(within(dialog).getByText("Writer")).toBeInTheDocument();
        expect(within(dialog).getByText("Seller")).toBeInTheDocument();
    });

    it("stays open after a role change so the next one needs no reopening", async () => {
        addAccountRole.mockResolvedValue({ ...user01, roles: ["SELLER", "WRITER", "BUYER"] });

        render(<AdminUsersPage />);
        await openRoleDialog();

        const dialog = await screen.findByRole("dialog");
        fireEvent.mouseDown(within(dialog).getByLabelText(/Select a role/));
        fireEvent.click(await screen.findByRole("option", { name: "Buyer" }));
        fireEvent.click(within(dialog).getByRole("button", { name: "Add role" }));

        await waitFor(() => expect(addAccountRole).toHaveBeenCalled());
        expect(screen.getByRole("dialog")).toBeInTheDocument();
    });

    // -------------------------------------------------------------- status

    it("deactivates only after an explicit confirmation", async () => {
        setAccountActive.mockResolvedValue({ ...user01, active: false });

        render(<AdminUsersPage />);
        const row = await screen.findByRole("row", { name: /user01/ });
        fireEvent.click(within(row).getByRole("button", { name: /Actions for user01/ }));
        fireEvent.click(await screen.findByRole("menuitem", { name: "Deactivate" }));

        expect(setAccountActive).not.toHaveBeenCalled();

        const dialog = await screen.findByRole("dialog");
        expect(
            within(dialog).getByText(/will not be able to sign in/i)
        ).toBeInTheDocument();

        fireEvent.click(within(dialog).getByRole("button", { name: "Deactivate" }));

        await waitFor(() => expect(setAccountActive).toHaveBeenCalledWith("user01", false));
    });

    // -------------------------------------------------------------- removal

    /**
     * Removal is irreversible, so the username has to be retyped before the button works.
     */
    it("refuses to remove until the username is typed back", async () => {
        removeAccount.mockResolvedValue({ username: "user01", deleted: true });

        render(<AdminUsersPage />);
        const row = await screen.findByRole("row", { name: /user01/ });
        fireEvent.click(within(row).getByRole("button", { name: /Actions for user01/ }));
        fireEvent.click(await screen.findByRole("menuitem", { name: "Remove account" }));

        const dialog = await screen.findByRole("dialog");
        const confirmButton = within(dialog).getByRole("button", { name: "Remove account" });
        expect(confirmButton).toBeDisabled();

        fireEvent.change(within(dialog).getByLabelText("Type the username to confirm"), {
            target: { value: "user01" },
        });

        await waitFor(() => expect(confirmButton).toBeEnabled());
        fireEvent.click(confirmButton);

        await waitFor(() => expect(removeAccount).toHaveBeenCalledWith("user01"));
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    // -------------------------------------------------------------- filters

    it("matches a secondary role, so filtering writer finds a seller", async () => {
        render(<AdminUsersPage />);
        await screen.findByText("user01");

        fireEvent.mouseDown(screen.getByLabelText("Role"));
        fireEvent.click(await screen.findByRole("option", { name: "Writer" }));

        // The filter row debounces for a second before it is applied, so the first
        // call (unfiltered) is expected and only a later one carries the role.
        await waitFor(
            () =>
                expect(fetchAccountPage).toHaveBeenCalledWith(
                    expect.objectContaining({
                        filters: expect.objectContaining({ role: "WRITER" }),
                    })
                ),
            { timeout: 4000 }
        );
    });
});
