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
    PAGE_SIZE: 20,
}));

// react-router-dom 7 resolves react-router/dom through a subpath Jest cannot reach,
// so the page's only use of the package (a Link for the management page) is stubbed.
// React is required inside the factory: a mock factory may not close over module scope.
jest.mock("react-router-dom", () => {
    const React = require("react");
    return {
        Link: ({ to, children, ...rest }) =>
            React.createElement("a", { href: to, ...rest }, children),
        useNavigate: () => jest.fn(),
    };
});

// The popup performs its own request on mount; the feed suite is not about it.
jest.mock("../components/news/NewsModerationPopup", () => () => null);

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
     * What the page owes the reader after a post is created: the first page is
     * reloaded from the server, which is also what refreshes the totals the
     * numbered pagination reads. The composer closes itself once it has saved.
     */
    it("reloads the first page after a post is created", async () => {
        asRole(["seller", "writer"]);
        fetchFeed
            .mockResolvedValueOnce({ data: { guidelines: [], posts: [], totalPages: 1, totalElements: 0 } })
            .mockResolvedValueOnce({
                data: {
                    guidelines: [],
                    posts: [{ uuid: "new", title: "Just posted" }],
                    totalPages: 1,
                    totalElements: 1,
                },
            });

        render(<NewsPage />);
        await waitFor(() => expect(fetchFeed).toHaveBeenCalledTimes(1));
        expect(screen.queryByText("Just posted")).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Create post" }));
        fireEvent.click(await screen.findByRole("button", { name: "stub composer" }));

        await expect(screen.findByText("Just posted")).resolves.toBeInTheDocument();
        expect(fetchFeed).toHaveBeenCalledTimes(2);
        expect(fetchFeed).toHaveBeenLastCalledWith({ sort: "new", page: 1 });
    });

    /** The numbered feed is a server read: page 2 must not be sliced locally. */
    it("asks the server for the next numbered page", async () => {
        asRole(["buyer"]);
        fetchFeed.mockResolvedValue({
            data: {
                guidelines: [],
                posts: [{ uuid: "p1", title: "First page post" }],
                page: 1,
                size: 20,
                totalPages: 2,
                totalElements: 21,
            },
        });

        render(<NewsPage />);
        await waitFor(() => expect(fetchFeed).toHaveBeenCalledWith({ sort: "new", page: 1 }));

        fireEvent.click(await screen.findByRole("button", { name: /Go to page 2/i }));

        await waitFor(() => expect(fetchFeed).toHaveBeenCalledWith({ sort: "new", page: 2 }));
    });

    /** Search is deliberately a browser-side filter over the page on screen. */
    it("filters the current page by title and body", async () => {
        asRole(["buyer"]);
        fetchFeed.mockResolvedValue({
            data: {
                guidelines: [],
                posts: [
                    { uuid: "a", title: "Alpha" },
                    { uuid: "b", title: "Beta", body: "an alpha mention" },
                ],
                totalPages: 1,
                totalElements: 2,
            },
        });

        render(<NewsPage />);
        await screen.findByText("Alpha");

        fireEvent.change(screen.getByLabelText("Search this page"), {
            target: { value: "beta" },
        });

        expect(screen.queryByText("Alpha")).not.toBeInTheDocument();
        expect(screen.getByText("Beta")).toBeInTheDocument();
        // The filter is local: no second feed request was made.
        expect(fetchFeed).toHaveBeenCalledTimes(1);
    });
});
