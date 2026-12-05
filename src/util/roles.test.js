import { ADMIN_ROLES, NEWS_AUTHOR_ROLES, landingRouteFor } from "./roles";

/**
 * Landing precedence for a MULTI-role session.
 *
 * Capability and landing are two different questions, and conflating them is what makes
 * a seller-who-is-also-a-writer look broken. A set has to yield exactly one screen, and
 * the order below is the decision: the admin workspace outranks everything because it is
 * the only one that acts on other people's data; a business role outranks WRITER because
 * writer is a capability with no workspace of its own.
 */
describe("landingRouteFor", () => {
    it("sends a seller who is also a writer to the seller workspace", () => {
        expect(
            landingRouteFor({ roles: ["seller", "writer"], isAuthenticated: true })
        ).toBe("/home");
    });

    it("still treats a seller who was granted admin as an administrator", () => {
        // Order of the set must not matter: the precedence decides, not roles[0].
        expect(
            landingRouteFor({ roles: ["seller", "admin"], isAuthenticated: true })
        ).toBe("/adminHome");
        expect(
            landingRouteFor({ roles: ["admin", "seller"], isAuthenticated: true })
        ).toBe("/adminHome");
    });

    it("sends a writer with no other role to the news feed", () => {
        expect(landingRouteFor({ roles: ["writer"], isAuthenticated: true })).toBe("/news");
    });

    it("sends a buyer to the shared home, which outranks the writer capability", () => {
        // A buyer shares the home page with a seller; the page hides the seller
        // tools, so no role set containing BUYER falls back to the plan screen.
        expect(
            landingRouteFor({ roles: ["buyer", "writer"], isAuthenticated: true })
        ).toBe("/home");
    });

    /**
     * Backwards compatibility: a session restored from a pre-multi-role store carries
     * only the single role, and must land where it did before.
     */
    it("falls back to the primary role when no set was stored", () => {
        expect(landingRouteFor({ roles: [], userRole: "seller", isAuthenticated: true })).toBe(
            "/home"
        );
        expect(landingRouteFor({ roles: undefined, userRole: "admin", isAuthenticated: true })).toBe(
            "/adminHome"
        );
    });

    it("asks for the login screen when nobody is signed in", () => {
        expect(landingRouteFor({ roles: [], isAuthenticated: false })).toBe("/login");
    });

    it("recognises an unrecognised role as non-admin rather than crashing", () => {
        expect(
            landingRouteFor({ roles: ["someone-new"], isAuthenticated: true })
        ).toBe("/morePlan");
    });

    it("keeps both admin authorities in the admin group, as the gateway does", () => {
        expect(ADMIN_ROLES).toEqual(["admin", "badminton_admin"]);
        expect(NEWS_AUTHOR_ROLES).toEqual(["admin", "badminton_admin", "writer"]);
    });
});
