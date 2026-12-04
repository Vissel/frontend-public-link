import {
    acquireRefreshSlot,
    awaitSharedRefresh,
    decideClaimAcquired,
    isClearlyOffline,
} from "./authCoordinator";
import { clearAuthStorage, getStoredAuth, storeAuth } from "./authStorage";

/**
 * The coordinator keeps the one-use refresh rotation single-owner across tabs. In
 * jsdom IndexedDB is absent, so acquireRefreshSlot must degrade to the per-tab
 * fallback rather than throw, and the pure decision + waiter logic still hold.
 */
describe("decideClaimAcquired", () => {
    const now = 1_000_000;
    const state = { generation: 5 };

    it("acquires when there is no existing claim", () => {
        expect(decideClaimAcquired(null, state, "tabA", now)).toBe(true);
    });

    it("does not steal another tab's live claim for the same generation", () => {
        const existing = { generation: 5, tabId: "tabB", deadline: now + 30_000 };
        expect(decideClaimAcquired(existing, state, "tabA", now)).toBe(false);
    });

    it("takes over a claim whose deadline elapsed (dead owner)", () => {
        const existing = { generation: 5, tabId: "tabB", deadline: now - 1 };
        expect(decideClaimAcquired(existing, state, "tabA", now)).toBe(true);
    });

    it("takes over a claim from a different generation (account switched)", () => {
        const existing = { generation: 4, tabId: "tabB", deadline: now + 30_000 };
        expect(decideClaimAcquired(existing, state, "tabA", now)).toBe(true);
    });

    it("lets the owning tab re-acquire its own claim", () => {
        const existing = { generation: 5, tabId: "tabA", deadline: now + 30_000 };
        expect(decideClaimAcquired(existing, state, "tabA", now)).toBe(true);
    });
});

describe("acquireRefreshSlot (no IndexedDB in jsdom)", () => {
    it("falls back instead of throwing when the store is unavailable", async () => {
        const slot = await acquireRefreshSlot({ generation: 1, revision: 0 });
        expect(slot.role).toBe("fallback");
    });
});

describe("awaitSharedRefresh", () => {
    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        clearAuthStorage();
    });

    it("resolves 'advanced' when a peer publishes a newer revision", async () => {
        storeAuth({ token: "t1", username: "u1", userRole: "seller", refreshToken: "r1" });
        const start = getStoredAuth();

        setTimeout(() => {
            storeAuth({ token: "t2", username: "u1", userRole: "seller", refreshToken: "r2" }, { bump: "revision" });
        }, 10);

        const outcome = await awaitSharedRefresh(start, Date.now() + 1000);
        expect(outcome.outcome).toBe("advanced");
        expect(outcome.live.revision).toBeGreaterThan(start.revision);
    });

    it("resolves 'changed' when the generation moves (logout / switch)", async () => {
        storeAuth({ token: "t1", username: "u1", userRole: "seller", refreshToken: "r1" });
        const start = getStoredAuth();

        setTimeout(() => clearAuthStorage(), 10);

        const outcome = await awaitSharedRefresh(start, Date.now() + 1000);
        expect(outcome.outcome).toBe("changed");
    });

    it("resolves 'timeout' when the owner never publishes and the deadline passes", async () => {
        storeAuth({ token: "t1", username: "u1", userRole: "seller", refreshToken: "r1" });
        const start = getStoredAuth();

        const outcome = await awaitSharedRefresh(start, Date.now() + 30);
        expect(outcome.outcome).toBe("timeout");
    });
});

describe("isClearlyOffline", () => {
    const original = navigator.onLine;
    afterEach(() => {
        Object.defineProperty(navigator, "onLine", { value: original, configurable: true });
    });

    it("is false when the browser reports a connection", () => {
        Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
        expect(isClearlyOffline()).toBe(false);
    });

    it("is true when the browser reports offline", () => {
        Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
        expect(isClearlyOffline()).toBe(true);
    });
});
