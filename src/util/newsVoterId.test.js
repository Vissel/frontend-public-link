import { getNewsVoterToken } from "./newsVoterId";

const STORAGE_KEY = "publiclink.news.deviceId";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe("news voter token", () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    it("is UUID-shaped, because news-app discards anything else", () => {
        expect(getNewsVoterToken()).toMatch(UUID_PATTERN);
    });

    it("stays the same across calls so one browser casts one vote", () => {
        const first = getNewsVoterToken();

        expect(getNewsVoterToken()).toBe(first);
        expect(window.localStorage.getItem(STORAGE_KEY)).toBe(first);
    });

    it("re-mints a stored value that is not a UUID instead of sending it", () => {
        window.localStorage.setItem(STORAGE_KEY, "not-a-uuid");

        expect(getNewsVoterToken()).toMatch(UUID_PATTERN);
        expect(window.localStorage.getItem(STORAGE_KEY)).not.toBe("not-a-uuid");
    });

    it("still works when storage is unavailable (private mode)", () => {
        const descriptor = Object.getOwnPropertyDescriptor(window, "localStorage");
        Object.defineProperty(window, "localStorage", {
            configurable: true,
            value: {
                getItem: () => {
                    throw new Error("SecurityError");
                },
                setItem: () => {
                    throw new Error("SecurityError");
                },
                removeItem: () => {
                    throw new Error("SecurityError");
                },
            },
        });

        try {
            const token = getNewsVoterToken();
            expect(token).toMatch(UUID_PATTERN);
            // Held for the page, so a second tap can still toggle the first vote.
            expect(getNewsVoterToken()).toBe(token);
        } finally {
            Object.defineProperty(window, "localStorage", descriptor);
        }
    });
});
