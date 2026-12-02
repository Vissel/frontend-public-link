import { fetchFeed, fetchPost, votePost, createPost, sharePost } from "./newsApi";
import { getNewsVoterToken } from "../util/newsVoterId";

jest.mock("./index", () => ({
    newsApi: {
        get: jest.fn(() => Promise.resolve({ data: {} })),
        post: jest.fn(() => Promise.resolve({ data: {} })),
        put: jest.fn(() => Promise.resolve({ data: {} })),
        delete: jest.fn(() => Promise.resolve({ data: {} })),
    },
}));

const { newsApi } = jest.requireMock("./index");

// A public vote only dedupes if the browser key travels with it.
const voterHeader = () => ({ "X-Device-Id": getNewsVoterToken() });

beforeEach(() => {
    Object.values(newsApi).forEach((fn) => fn.mockClear());
});

describe("news API audience split", () => {
    it("reads go to the permit-all namespace carrying the voter key", async () => {
        await fetchFeed({ sort: "top" });
        expect(newsApi.get).toHaveBeenCalledWith(
            "/api/v1/public/posts",
            expect.objectContaining({ params: expect.objectContaining({ sort: "top" }), headers: voterHeader() })
        );

        await fetchPost("aaaa-1111");
        expect(newsApi.get).toHaveBeenCalledWith("/api/v1/public/posts/aaaa-1111", {
            headers: voterHeader(),
        });
    });

    it("voting is public too, and still carries the key that makes it a toggle", async () => {
        await votePost("aaaa-1111", 1);

        expect(newsApi.post).toHaveBeenCalledWith(
            "/api/v1/public/posts/aaaa-1111/vote",
            { vote: 1 },
            { headers: voterHeader() }
        );
    });

    it("counting a share stays anonymous", async () => {
        await sharePost("aaaa-1111");

        expect(newsApi.post).toHaveBeenCalledWith("/api/v1/public/posts/aaaa-1111/share");
    });

    it("authoring stays on the authenticated namespace", async () => {
        const body = new FormData();
        body.append("title", "news");

        await createPost(body);

        expect(newsApi.post).toHaveBeenCalledWith("/api/v1/posts", body);
        // No device key on a write that already has a real identity.
        expect(newsApi.post.mock.calls[0][2]).toBeUndefined();
    });
});
