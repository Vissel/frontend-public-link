import { fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "@mui/material";
import i18n from "../../i18n";
import theme from "../../theme";
import CommentItem from "./CommentItem";

// Keep the real avatar/composer; only isolate the network boundary from axios.
jest.mock("../../api/commentApi", () => ({
    commentFileUrl: (relative) => `http://gateway.test${relative}`,
    fetchAuthorAvatar: jest.fn(),
}));

const { fetchAuthorAvatar } = jest.requireMock("../../api/commentApi");

const buildComment = (overrides = {}) => ({
    uuid: "comment-1",
    authorUsername: "writerA",
    authorDisplayName: " \tAlice Writer\n",
    content: "A helpful comment",
    createdAt: "2026-11-27T09:00:00Z",
    attachments: [],
    ...overrides,
});

const renderComment = (comment, props = {}) =>
    render(
        <ThemeProvider theme={theme}>
            <CommentItem comment={comment} {...props} />
        </ThemeProvider>
    );

let handlerErrors;
const collectError = (event) => handlerErrors.push(event.error || event.message);

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    fetchAuthorAvatar.mockClear();
    handlerErrors = [];
    window.addEventListener("error", collectError);
});

afterEach(() => {
    window.removeEventListener("error", collectError);
    expect(handlerErrors).toEqual([]);
    expect(fetchAuthorAvatar).not.toHaveBeenCalled();
});

describe("CommentItem author identity", () => {
    it("shows the trimmed full name, initials and tooltip instead of the login", async () => {
        renderComment(buildComment());

        expect(screen.getByText("Alice Writer").textContent).toBe("Alice Writer");
        expect(screen.queryByText("writerA")).not.toBeInTheDocument();
        fireEvent.mouseOver(screen.getByText("AW"));
        expect((await screen.findByRole("tooltip")).textContent).toBe("Alice Writer");
    });

    it.each([undefined, null, "", " \t\n"])(
        "uses the username for the label and initials when the full name is %p",
        (authorDisplayName) => {
            renderComment(buildComment({ authorDisplayName }));

            expect(screen.getByText("writerA").textContent).toBe("writerA");
            expect(screen.getByText("WR")).toBeInTheDocument();
            expect(screen.queryByText("Alice Writer")).not.toBeInTheDocument();
        }
    );

    it("uses the username tooltip when the full name is whitespace-only", async () => {
        renderComment(buildComment({ authorDisplayName: " \t " }));

        fireEvent.mouseOver(screen.getByText("WR"));
        expect((await screen.findByRole("tooltip")).textContent).toBe("writerA");
    });

    it("renders an em-dash when both names are unavailable", () => {
        renderComment(buildComment({ authorDisplayName: null, authorUsername: null }));

        expect(screen.getByText("—")).toBeInTheDocument();
        expect(screen.getByText("?")).toBeInTheDocument();
    });

    it("keeps edit/delete ownership and action payloads tied to the login", () => {
        const comment = Object.freeze(buildComment());
        const onEdit = jest.fn();
        const onDelete = jest.fn();
        renderComment(comment, { currentUser: "writerA", onEdit, onDelete });

        fireEvent.click(screen.getByRole("button", { name: "Edit" }));
        fireEvent.change(screen.getByRole("textbox"), { target: { value: "Updated comment" } });
        fireEvent.click(screen.getByRole("button", { name: "Save" }));
        expect(onEdit).toHaveBeenCalledWith(comment, "Updated comment");

        fireEvent.click(screen.getByRole("button", { name: "Delete" }));
        expect(onDelete).toHaveBeenCalledWith(comment);
        expect(comment.authorUsername).toBe("writerA");
    });

    it.each(["Alice Writer", " \tAlice Writer\n", "otherUser", " writerA ", ""])(
        "does not grant ownership to %p merely because a display name is shown",
        (currentUser) => {
            renderComment(buildComment(), { currentUser });

            expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
            expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
        }
    );

    it.each([" Bob Reader ", " readerLogin "])(
        "trims the backend-resolved reply target %p without substituting the current author",
        (replyToName) => {
            renderComment(buildComment({ replyToName }));

            expect(screen.getByText(/^replying to /).textContent).toBe(`replying to ${replyToName.trim()}`);
        }
    );

    it.each([undefined, null, "", " \t\n"])("omits an unavailable reply target %p", (replyToName) => {
        renderComment(buildComment({ replyToName }));

        expect(screen.queryByText(/^replying to/)).not.toBeInTheDocument();
    });
});
