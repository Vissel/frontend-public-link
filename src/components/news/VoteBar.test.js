import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ThemeProvider } from "@mui/material";
import "../../i18n";
import i18n from "../../i18n";
import theme from "../../theme";
import VoteBar from "./VoteBar";

jest.mock("../../api/newsApi", () => ({
    votePost: jest.fn(),
}));

// Kept even though the component no longer routes on purpose: if a login gate
// is ever reintroduced, this is what catches it.
const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({ useNavigate: () => mockNavigate }));

// Anonymous is the case under test — liking a post must not need an account.
jest.mock("../../AuthContext", () => ({
    useAuth: () => ({ isAuthenticated: false, username: null, userRole: null, auth: null }),
}));

const { votePost } = jest.requireMock("../../api/newsApi");

const renderBar = (onReconcile) =>
    render(
        <ThemeProvider theme={theme}>
            <VoteBar post={{ uuid: "aaaa-1111", score: 4, myVote: null }} onReconcile={onReconcile} />
        </ThemeProvider>
    );

const upvote = () => screen.getByLabelText("Upvote");
const shownScore = () => screen.getByText(/^-?\d+$/).textContent;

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
    votePost.mockReset();
    mockNavigate.mockClear();
});

describe("VoteBar for a signed-out visitor", () => {
    it("sends the vote instead of bouncing to the login page", () => {
        votePost.mockReturnValue(new Promise(() => { })); // never settles: isolates the click
        renderBar();

        const errors = clickAndCollectErrors(upvote());

        expect(errors).toHaveLength(0);
        expect(votePost).toHaveBeenCalledWith("aaaa-1111", 1);
        expect(mockNavigate).not.toHaveBeenCalled();
    });

    it("bumps the score at once, then reconciles with the server tallies", async () => {
        votePost.mockResolvedValue({ data: { score: 5, myVote: 1 } });
        const onReconcile = jest.fn();
        renderBar(onReconcile);

        clickAndCollectErrors(upvote());
        expect(shownScore()).toBe("5");

        await waitFor(() => expect(onReconcile).toHaveBeenCalledTimes(1));
        expect(onReconcile).toHaveBeenCalledWith(
            expect.objectContaining({ uuid: "aaaa-1111", score: 5, myVote: 1 })
        );
    });

    it("toggles the same tap off again, exactly like a signed-in vote", async () => {
        votePost
            .mockResolvedValueOnce({ data: { score: 5, myVote: 1 } })
            .mockResolvedValueOnce({ data: { score: 4, myVote: null } });
        renderBar();

        clickAndCollectErrors(upvote());
        // The arrow is disabled while the request is in flight; wait for it back.
        await waitFor(() => expect(upvote()).not.toBeDisabled());

        clickAndCollectErrors(upvote());

        await waitFor(() => expect(votePost).toHaveBeenCalledTimes(2));
        expect(votePost).toHaveBeenLastCalledWith("aaaa-1111", 1);
        await waitFor(() => expect(shownScore()).toBe("4"));
    });

    it("rolls the optimistic number back when the request fails", async () => {
        votePost.mockRejectedValueOnce(new Error("offline"));
        renderBar();

        clickAndCollectErrors(upvote());
        expect(shownScore()).toBe("5");

        await waitFor(() => expect(shownScore()).toBe("4"));
    });
});
