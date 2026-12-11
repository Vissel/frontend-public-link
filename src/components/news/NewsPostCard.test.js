import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ThemeProvider } from "@mui/material";
import "../../i18n";
import i18n from "../../i18n";
import theme from "../../theme";
import NewsPostCard from "./NewsPostCard";

jest.mock("../../api/newsApi", () => ({
    votePost: jest.fn(() => Promise.resolve({ data: { score: 1, myVote: 1 } })),
    sharePost: jest.fn(() => Promise.resolve({ data: { shareCount: 4 } })),
    newsFileUrl: (relative) => `http://gateway.test${relative}`,
    postShareUrl: (uuid) => `http://app.test/news/${uuid}`,
}));

const mockNavigate = jest.fn();
// Replaced wholesale rather than spread over requireActual: the card only
// needs useNavigate, and loading the real package drags in the
// react-router/dom subpath export, which Jest's resolver cannot reach in
// react-router-dom 7 (same arrangement as MorePlanPage.test).
jest.mock("react-router-dom", () => ({
    useNavigate: () => mockNavigate,
}));

jest.mock("../../AuthContext", () => ({
    useAuth: () => ({ isAuthenticated: true, username: "writerA", userRole: "seller", auth: {} }),
}));

// Exercise the real avatar (including its tooltip) without importing axios.
jest.mock("../../api/commentApi", () => ({
    commentFileUrl: (relative) => `http://gateway.test${relative}`,
    fetchAuthorAvatar: jest.fn(),
}));

const { votePost } = jest.requireMock("../../api/newsApi");
const { fetchAuthorAvatar } = jest.requireMock("../../api/commentApi");

const buildPost = (overrides = {}) => ({
    uuid: "aaaa-1111",
    type: "NEWS",
    title: "Accidentally overheard a great release",
    body: "As I was opening the app yesterday…",
    authorUsername: "writerA",
    authorDisplayName: "Alice Writer",
    upCount: 0,
    downCount: 0,
    score: 0,
    shareCount: 3,
    commentCount: 3,
    myVote: null,
    deleted: false,
    createdAt: "2026-11-27T09:00:00Z",
    editedAt: null,
    images: [],
    ...overrides,
});

const buildMedia = (index, kind = "IMAGE") => ({
    uuid: `img-${index}`,
    kind,
    ordinal: index,
    fileName: kind === "VIDEO" ? `clip-${index}.mp4` : `photo-${index}.png`,
    mimeType: kind === "VIDEO" ? "video/mp4" : "image/png",
    url: `/news/api/v1/public/media/img-${index}`,
    widthPx: 1200,
    heightPx: 900,
    sizeBytes: 200000,
});

const renderCard = (post) =>
    render(
        <ThemeProvider theme={theme}>
            <NewsPostCard post={post} variant="feed" />
        </ThemeProvider>
    );

// React 19 reports an error thrown inside an event handler as a window error
// event instead of rethrowing, so clicks have to be observed through it.
const clickAndCollectErrors = (element) => {
    const errors = [];
    const onError = (event) => errors.push(event.error || event.message);
    window.addEventListener("error", onError);
    try {
        fireEvent.click(element);
    } finally {
        window.removeEventListener("error", onError);
    }
    return errors;
};

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    votePost.mockClear();
    mockNavigate.mockClear();
    fetchAuthorAvatar.mockClear();
});

afterEach(() => {
    expect(fetchAuthorAvatar).not.toHaveBeenCalled();
});

describe("NewsPostCard", () => {
    it("renders author, title and the live comment count", () => {
        renderCard(buildPost());

        expect(screen.getByText("Accidentally overheard a great release")).toBeInTheDocument();
        expect(screen.getByText("Alice Writer")).toBeInTheDocument();
        expect(screen.getByText("3 comments")).toBeInTheDocument();
    });

    it.each(["NEWS", "GUIDELINE"])(
        "%s prefers the trimmed full name in the label, image alt and tooltip",
        async (type) => {
            renderCard(buildPost({ type, authorDisplayName: " \tAlice Writer\n" }));

            expect(screen.getByText("Alice Writer").textContent).toBe("Alice Writer");
            expect(screen.queryByText("writerA")).not.toBeInTheDocument();
            const avatar = screen.getByRole("img", { name: "Alice Writer" });
            expect(avatar).toHaveAttribute("alt", "Alice Writer");
            // Image identity remains the username, never the visible full name.
            expect(avatar).toHaveAttribute("src", "http://gateway.test/comment/api/v1/public/avatar/writerA");
            fireEvent.mouseOver(avatar);
            expect((await screen.findByRole("tooltip")).textContent).toBe("Alice Writer");
        }
    );

    it.each([undefined, null, "", " \t\n"])(
        "falls back to the username in the label and tooltip when the full name is %p",
        async (authorDisplayName) => {
            renderCard(buildPost({ authorDisplayName }));

            expect(screen.getByText("writerA").textContent).toBe("writerA");
            const avatar = screen.getByRole("img", { name: "writerA" });
            expect(avatar).toHaveAttribute("alt", "writerA");
            fireEvent.mouseOver(avatar);
            expect((await screen.findByRole("tooltip")).textContent).toBe("writerA");
        }
    );

    it.each([
        [" Alice Writer ", "Alice Writer", "AW"],
        [" \t ", "writerA", "WR"],
    ])("keeps the resolved name and initials after an avatar error for %p", async (authorDisplayName, name, initials) => {
        renderCard(buildPost({ authorDisplayName }));

        fireEvent.error(screen.getByRole("img", { name }));
        const fallback = await screen.findByText(initials);
        fireEvent.mouseOver(fallback);
        expect((await screen.findByRole("tooltip")).textContent).toBe(name);
    });

    it("upvote updates the score optimistically without a handler crash", async () => {
        renderCard(buildPost());

        const up = screen.getByLabelText("Upvote");
        expect(clickAndCollectErrors(up)).toEqual([]);
        expect(screen.getByText("1")).toBeInTheDocument();

        await waitFor(() => expect(votePost).toHaveBeenCalledWith("aaaa-1111", 1));
    });

    it("a vote click does not navigate the card", () => {
        renderCard(buildPost());

        clickAndCollectErrors(screen.getByLabelText("Upvote"));
        expect(mockNavigate).not.toHaveBeenCalled();
    });

    it("guideline cards carry no vote bar and show the pinned chip", () => {
        renderCard(buildPost({ type: "GUIDELINE", title: "House rules" }));

        expect(screen.queryByLabelText("Upvote")).toBeNull();
        expect(screen.getByText("Pinned")).toBeInTheDocument();
    });

    it("clicking the card opens the detail page", () => {
        renderCard(buildPost());

        fireEvent.click(screen.getByText("Accidentally overheard a great release"));
        expect(mockNavigate).toHaveBeenCalledWith("/news/aaaa-1111");
    });

    it("deleted posts render the placeholder instead of the content", () => {
        renderCard(buildPost({ deleted: true }));

        expect(screen.getByText("This post was deleted.")).toBeInTheDocument();
        expect(screen.queryByLabelText("Upvote")).toBeNull();
    });

    /**
     * The More button is the per-card rendering valve: the collapsed card clamps
     * the body and hides the heavy media, and expanding affects only this card.
     * It must not bubble into the card's navigation.
     */
    it("expands and collapses one card from its More button without navigating", () => {
        renderCard(buildPost({ body: "word ".repeat(120) }));

        fireEvent.click(screen.getByRole("button", { name: "More" }));

        expect(mockNavigate).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: "Less" })).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Less" }));
        expect(screen.getByRole("button", { name: "More" })).toBeInTheDocument();
    });

    it("offers no More button when there is nothing to expand", () => {
        renderCard(buildPost({ body: "Short body." }));

        expect(screen.queryByRole("button", { name: "More" })).not.toBeInTheDocument();
    });

    it("shows the stored delete reason on a tombstone", () => {
        renderCard(
            buildPost({
                deleted: true,
                deletionReason: "This post was deleted because it was inappropriate.",
                restoreUntil: "2026-11-28T09:00:00Z",
            })
        );

        expect(
            screen.getByText("This post was deleted because it was inappropriate.")
        ).toBeInTheDocument();
    });

    /**
     * A feed card shows the pictures themselves. Replacing the collage with one
     * thumbnail and a "4 images" chip made a four-photo post look like a
     * one-photo post, so the cells are asserted one by one AND the chip is
     * asserted gone — that is the design being protected here.
     */
    it("renders the whole image collage in the feed instead of a thumbnail and a count", () => {
        renderCard(buildPost({ media: [1, 2, 3, 4].map((index) => buildMedia(index)) }));

        [1, 2, 3, 4].forEach((index) => {
            expect(
                screen.getByRole("button", { name: `Enlarge image ${index}` })
            ).toBeInTheDocument();
        });
        expect(screen.getAllByRole("img", { name: /^photo-/ })).toHaveLength(4);
        expect(screen.queryByText("4 images")).not.toBeInTheDocument();
        // All four pictures are already on screen, so there is nothing to expand.
        expect(screen.queryByRole("button", { name: "More" })).not.toBeInTheDocument();
    });

    it("keeps a video folded behind More while the images stay visible", () => {
        renderCard(
            buildPost({
                body: "Short body.",
                media: [buildMedia(1), buildMedia(2), buildMedia(3, "VIDEO")],
            })
        );

        expect(screen.getByRole("button", { name: "Enlarge image 1" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Enlarge image 2" })).toBeInTheDocument();
        expect(screen.getByText("1 video")).toBeInTheDocument();
        // The player is not mounted yet: a page of twenty posts must not start
        // twenty players. The video is addressed by the aria-label the player
        // carries, which is how the page itself finds it.
        expect(screen.queryByLabelText("clip-3.mp4")).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "More" }));

        expect(screen.getByLabelText("clip-3.mp4")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Enlarge image 1" })).toBeInTheDocument();
    });
});
