import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "../i18n";
import NewsPage from "./NewsPage";
import { fetchFeed } from "../api/newsApi";

const mockAuth = jest.fn();

jest.mock("../AuthContext", () => ({
    useAuth: () => mockAuth(),
}));

jest.mock("../api/newsApi", () => ({
    fetchFeed: jest.fn(),
    createPost: jest.fn(),
    createGuideline: jest.fn(),
}));

// The card renders as its title so the page's own job - folding a new post into the
// list - is observable without pulling in the comment service or the image collage.
// JSX is used rather than React.createElement because a mock factory may not reference
// out-of-scope variables, and this project compiles JSX through the automatic runtime.
jest.mock("../components/news/NewsPostCard", () => ({ post }) => (
    <div data-testid="card">{post?.title || ""}</div>
));
jest.mock("../components/news/NewsComposerDialog", () => ({ open, onSaved }) =>
    open ? (
        <button onClick={() => onSaved({ uuid: "new", type: "NEWS", title: "Just posted" })}>
            stub composer
        </button>
    ) : null
);

const asRole = (roles, { authenticated = true } = {}) =>
    mockAuth.mockReturnValue({
        auth: authenticated ? { token: "t" } : null,
        isAuthenticated: authenticated,
        roles,
        userRole: roles[0] || "anonymoususer",
        username: "user01",
        hasRole: (role) => roles.includes(String(role || "").toLowerCase()),
        hasAnyRole: (candidates = []) => candidates.some((role) => roles.includes(role)),
    });

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    jest.clearAllMocks();
    fetchFeed.mockResolvedValue({ data: { guidelines: [], posts: [], nextCursor: null } });
});

/**
 * Who may see the composer now that authoring needs a role.
 *
 * The feed itself stays open to everyone, including anonymous visitors - that is the
 * product. Only publishing is gated, and the gate has to be visible in the UI: a signed-in
 * buyer who finds the button gone with no explanation will report it as a broken page.
 */
describe("NewsPage authoring gate", () => {
    it("shows the composer to a writer", async () => {
        asRole(["seller", "writer"]);

        render(<NewsPage />);

        await waitFor(() => expect(fetchFeed).toHaveBeenCalled());
        expect(screen.getByRole("button", { name: "Create post" })).toBeInTheDocument();
    });

    it("shows the composer to an admin who never needed the writer role", async () => {
        asRole(["admin"]);

        render(<NewsPage />);

        await waitFor(() => expect(fetchFeed).toHaveBeenCalled());
        expect(screen.getByRole("button", { name: "Create post" })).toBeInTheDocument();
    });

    it("hides the composer from a signed-in buyer and tells them why", async () => {
        asRole(["buyer"]);

        render(<NewsPage />);

        await waitFor(() => expect(fetchFeed).toHaveBeenCalled());
        expect(screen.queryByRole("button", { name: "Create post" })).not.toBeInTheDocument();
        expect(screen.getByText(/Publishing needs the Writer role/i)).toBeInTheDocument();
    });

    it("still lets an anonymous visitor read the feed and asks them to sign in", async () => {
        asRole([], { authenticated: false });

        render(<NewsPage />);

        await waitFor(() => expect(fetchFeed).toHaveBeenCalled());
        expect(screen.queryByRole("button", { name: "Create post" })).not.toBeInTheDocument();
        // The reader-facing promise is unchanged: reading and liking stay open.
        expect(screen.getByText(/Reading and liking are open to everyone/i)).toBeInTheDocument();
        expect(screen.queryByText(/Publishing needs the Writer role/i)).not.toBeInTheDocument();
    });

    /**
     * The route is public, so an admin reaches the feed like anyone else. Before this
     * change /news sat behind a SELLER|BUYER guard, which bounced a logged-in admin
     * straight back to the login form.
     */
    it("renders the feed for an admin rather than bouncing them", async () => {
        asRole(["admin"]);

        render(<NewsPage />);

        await waitFor(() => expect(fetchFeed).toHaveBeenCalled());
        expect(screen.getByRole("tab", { name: "New" })).toBeInTheDocument();
        expect(screen.queryByText(/Sign in to post and comment/i)).not.toBeInTheDocument();
    });

    /**
     * What the page owes the reader after a post is created: the new entry appears at
     * the top of the feed without a refetch. The composer closes itself once it has
     * saved - that is its own contract, not this page's - so only the prepend is
     * asserted here.
     */
    it("prepends the created post to the feed", async () => {
        asRole(["seller", "writer"]);

        render(<NewsPage />);
        await waitFor(() => expect(fetchFeed).toHaveBeenCalled());
        expect(screen.queryByText("Just posted")).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Create post" }));
        fireEvent.click(await screen.findByRole("button", { name: "stub composer" }));

        await expect(screen.findByText("Just posted")).resolves.toBeInTheDocument();
        // A fresh post belongs at the head of the list, not appended after the feed.
        expect(screen.getAllByTestId("card")[0]).toHaveTextContent("Just posted");
    });
});
