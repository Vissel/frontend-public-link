import {
    AUTH_ENVELOPE_KEY,
    AUTH_STORAGE_KEYS,
    clearAuthStorage,
    getStoredAuth,
    storeAuth,
} from "./authStorage";

/**
 * The session moved from a per-tab store to ONE shared localStorage envelope: a new
 * tab of the same browser now inherits the login, a logout/switch reaches every tab,
 * and account isolation is enforced by tearing down the outgoing account's state on a
 * generation change (App.js) plus cross-tab refresh coordination (authCoordinator.js)
 * - not by hiding the session from new tabs.
 */
describe("shared cross-tab auth session", () => {
    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
    });

    it("stores the session in the shared localStorage envelope", () => {
        storeAuth({ token: "t8", username: "micro08", userRole: "seller", refreshToken: "r8" });

        const raw = localStorage.getItem(AUTH_ENVELOPE_KEY);
        expect(raw).toBeTruthy();
        const env = JSON.parse(raw);
        expect(env.username).toBe("micro08");
        expect(env.token).toBe("t8");
        expect(getStoredAuth().username).toBe("micro08");
        expect(getStoredAuth().isAuthenticated).toBe(true);
    });

    it("purges the legacy per-field keys from both storages", () => {
        localStorage.setItem(AUTH_STORAGE_KEYS.token, "old");
        sessionStorage.setItem(AUTH_STORAGE_KEYS.username, "old");

        storeAuth({ token: "t8", username: "micro08", userRole: "seller" });

        expect(localStorage.getItem(AUTH_STORAGE_KEYS.token)).toBeNull();
        expect(sessionStorage.getItem(AUTH_STORAGE_KEYS.username)).toBeNull();
    });

    it("a fresh login bumps the generation, a refresh bumps only the revision", () => {
        storeAuth({ token: "t1", username: "u1", userRole: "seller", refreshToken: "r1" });
        const afterLogin = getStoredAuth();
        expect(afterLogin.generation).toBe(1);
        expect(afterLogin.revision).toBe(0);

        // refresh: same identity, new tokens
        storeAuth({ token: "t2", username: "u1", userRole: "seller", refreshToken: "r2" }, { bump: "revision" });
        const afterRefresh = getStoredAuth();
        expect(afterRefresh.generation).toBe(1); // NOT remounted
        expect(afterRefresh.revision).toBe(1);
        expect(afterRefresh.token).toBe("t2");

        // login as a different account: new generation
        storeAuth({ token: "t3", username: "u2", roles: ["BUYER"], refreshToken: "r3" });
        const afterSwitch = getStoredAuth();
        expect(afterSwitch.generation).toBe(2); // subtree remounts
        expect(afterSwitch.revision).toBe(0);
        expect(afterSwitch.username).toBe("u2");
    });

    it("clear writes a credential-free tombstone and bumps the generation", () => {
        storeAuth({ token: "t1", username: "u1", roles: ["SELLER", "WRITER"] });
        const before = getStoredAuth().generation;

        clearAuthStorage();
        const after = getStoredAuth();

        expect(after.isAuthenticated).toBe(false);
        expect(after.status).toBe("signedOut");
        expect(after.token).toBe("");
        expect(after.refreshToken).toBe("");
        expect(after.roles).toEqual([]);
        expect(after.generation).toBe(before + 1);
        // No raw credential survives in the shared store.
        expect(JSON.parse(localStorage.getItem(AUTH_ENVELOPE_KEY)).token).toBe("");
    });

    it("rejects a malformed or unsupported envelope instead of trusting it", () => {
        localStorage.setItem(AUTH_ENVELOPE_KEY, "{not json");
        expect(getStoredAuth().isAuthenticated).toBe(false);

        localStorage.setItem(AUTH_ENVELOPE_KEY, JSON.stringify({ schema: 999, generation: 1, revision: 0, status: "authenticated", token: "x" }));
        expect(getStoredAuth().isAuthenticated).toBe(false);
    });

    /**
     * A session must survive a reload knowing ALL its roles: storing only the first
     * would drop a seller+writer's composer with no explanation.
     */
    it("round-trips the whole role set", () => {
        storeAuth({ token: "t1", username: "user01", roles: ["SELLER", "WRITER"], userRole: "SELLER" });
        const stored = getStoredAuth();
        expect(stored.roles).toEqual(["seller", "writer"]);
        expect(stored.userRole).toBe("SELLER");
    });

    it("falls back to the single role when an envelope carries no roles array", () => {
        localStorage.setItem(
            AUTH_ENVELOPE_KEY,
            JSON.stringify({ schema: 1, generation: 1, revision: 0, status: "authenticated", token: "t1", userRole: "seller" })
        );
        expect(getStoredAuth().roles).toEqual(["seller"]);
    });

    it("drops a ROLE_ prefix and duplicates rather than storing both", () => {
        storeAuth({ token: "t1", username: "user01", roles: ["ROLE_WRITER", "writer", "SELLER"] });
        expect(getStoredAuth().roles).toEqual(["writer", "seller"]);
    });

    it("stays restorable while a refresh token exists even if the access token expired", () => {
        const expiredJwt = `h.${btoa(JSON.stringify({ exp: 1 })).replace(/=+$/, "")}.s`;
        storeAuth({ token: expiredJwt, username: "u1", userRole: "seller", refreshToken: "r1" });

        const stored = getStoredAuth();
        expect(stored.isExpired).toBe(false);
        expect(stored.isAuthenticated).toBe(true);
    });

    it("reports expired when the access token is dead and there is no refresh token", () => {
        const expiredJwt = `h.${btoa(JSON.stringify({ exp: 1 })).replace(/=+$/, "")}.s`;
        localStorage.setItem(
            AUTH_ENVELOPE_KEY,
            JSON.stringify({ schema: 1, generation: 1, revision: 0, status: "authenticated", token: expiredJwt, userRole: "seller", refreshToken: "" })
        );
        expect(getStoredAuth().isExpired).toBe(true);
    });

    it("dispatches the same-tab auth event so listeners re-read the shared store", () => {
        const handler = jest.fn();
        window.addEventListener("auth-state-changed", handler);
        storeAuth({ token: "t1", username: "u1", userRole: "seller" });
        clearAuthStorage();
        window.removeEventListener("auth-state-changed", handler);
        expect(handler).toHaveBeenCalledTimes(2);
    });
});
