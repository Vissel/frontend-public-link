/**
 * Anonymous voter token for the public news feed.
 *
 * Liking a post needs no account, but the server still has to recognise the same
 * browser so a second tap toggles the vote instead of adding another one. This is
 * that identifier: a random UUID minted once and kept in localStorage, sent as
 * X-Device-Id. news-app stores it as `dev:<uuid>`, so it can never collide with a
 * signed-in username.
 *
 * Honest about what it is not: it is a convenience key, not a fraud control. A
 * visitor who clears site data gets a fresh token and can vote again, and the
 * gateway forwards this header untouched, so it can be spoofed. The alternative —
 * no key at all — would let one refresh add unlimited votes, which is worse.
 *
 * The value is always UUID-shaped because news-app rejects anything else rather
 * than storing an arbitrary client string as a unique key. crypto.randomUUID is
 * missing on a plain-http origin (QA) and in older WebViews, hence the ladder.
 */

const STORAGE_KEY = "publiclink.news.deviceId";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Storage disabled or full (private mode): hold the token for the page instead,
// so a visitor can still toggle their vote rather than being refused every tap.
const memoryFallback = new Map();

const randomBytes = (length) => {
    const bytes = new Uint8Array(length);
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
        crypto.getRandomValues(bytes);
        return bytes;
    }
    for (let i = 0; i < length; i += 1) {
        bytes[i] = Math.floor(Math.random() * 256);
    }
    return bytes;
};

/** RFC 4122 v4 shape, from the best randomness this context offers. */
const mintUuid = () => {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    const bytes = randomBytes(16);
    bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10xx
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

const usableStorage = () => {
    try {
        const probe = "__news_voter_probe__";
        window.localStorage.setItem(probe, "1");
        window.localStorage.removeItem(probe);
        return window.localStorage;
    } catch {
        return null;
    }
};

/**
 * The stable token for this browser, created on first call. A stored value that
 * is not a UUID (hand-edited, or written by an older build) is discarded and
 * re-minted rather than sent, because news-app would drop it anyway.
 */
export const getNewsVoterToken = () => {
    const storage = usableStorage();
    if (!storage) {
        if (!memoryFallback.has(STORAGE_KEY)) memoryFallback.set(STORAGE_KEY, mintUuid());
        return memoryFallback.get(STORAGE_KEY);
    }

    const stored = storage.getItem(STORAGE_KEY);
    if (stored && UUID_PATTERN.test(stored)) {
        return stored;
    }

    const minted = mintUuid();
    try {
        storage.setItem(STORAGE_KEY, minted);
    } catch {
        memoryFallback.set(STORAGE_KEY, minted);
    }
    return minted;
};

/** Headers every news request carries so anonymous votes and myVote survive reloads. */
export const newsVoterHeaders = () => ({ "X-Device-Id": getNewsVoterToken() });
