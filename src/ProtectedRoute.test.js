import React from "react";
import { render, screen } from "@testing-library/react";
import i18n from "./i18n";
import ProtectedRoute from "./ProtectedRoute";

const mockAuth = jest.fn();

jest.mock("./AuthContext", () => ({
    useAuth: () => mockAuth(),
}));

// react-router-dom's published dist resolves react-router/dom under Jest's CommonJS
// resolver, so the router is stubbed like every other route test here. ProtectedRoute
// only ever returns Navigate or Outlet, which is exactly what these stand in for.
// React is required inside the factory: a mock factory may not close over module scope.
jest.mock("react-router-dom", () => {
    const React = require("react");
    return {
        Navigate: ({ to, state }) =>
            React.createElement("div", {
                "data-testid": "navigate",
                "data-to": to,
                "data-denied": (state && state.deniedRole) || "none",
            }),
        Outlet: () => React.createElement("div", null, "routed page"),
    };
});

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

const gate = (allowedRoles) => render(<ProtectedRoute allowedRoles={allowedRoles} />);

/**
 * The route gate against a MULTI-role session.
 *
 * The whole point of granting a second role is that it works without displacing the
 * first, so the gate has to consult the set. A check written against the primary role
 * alone would bounce a seller who was just granted admin straight back to the login
 * form - and because that is the screen they came from, it reads as a broken password
 * rather than a permissions problem.
 */
describe("ProtectedRoute with several roles", () => {
    it("grants access on a secondary role, whatever its position in the set", () => {
        mockAuth.mockReturnValue({
            auth: { token: "t" },
            roles: ["seller", "admin"],
            userRole: "seller",
        });

        gate(["ADMIN"]);

        expect(screen.getByText("routed page")).toBeInTheDocument();
        expect(screen.queryByTestId("navigate")).not.toBeInTheDocument();
    });

    it("grants access when the required role is the only one held", () => {
        mockAuth.mockReturnValue({
            auth: { token: "t" },
            roles: ["admin"],
            userRole: "admin",
        });

        gate(["ADMIN"]);

        expect(screen.getByText("routed page")).toBeInTheDocument();
    });

    it("refuses a session that does not hold the role at all", () => {
        mockAuth.mockReturnValue({
            auth: { token: "t" },
            roles: ["seller", "writer"],
            userRole: "seller",
        });

        gate(["ADMIN"]);

        expect(screen.getByTestId("navigate")).toHaveAttribute("data-to", "/login");
    });

    /**
     * The reason travels with the redirect: a valid session that is merely not allowed
     * here used to land on an empty login form and be told nothing at all.
     */
    it("carries the denied role into the redirect so the login screen can explain it", () => {
        mockAuth.mockReturnValue({
            auth: { token: "t" },
            roles: ["buyer"],
            userRole: "buyer",
        });

        gate(["ADMIN"]);

        expect(screen.getByTestId("navigate")).toHaveAttribute("data-denied", "buyer");
    });

    it("matches a role name regardless of the case or ROLE_ prefix it was declared with", () => {
        mockAuth.mockReturnValue({
            auth: { token: "t" },
            roles: ["writer", "seller"],
            userRole: "seller",
        });

        gate(["ROLE_SELLER"]);

        expect(screen.getByText("routed page")).toBeInTheDocument();
    });

    it("sends a signed-out visitor to the login screen", () => {
        mockAuth.mockReturnValue({ auth: null, roles: ["admin"], userRole: "admin" });

        gate(["ADMIN"]);

        expect(screen.getByTestId("navigate")).toHaveAttribute("data-to", "/login");
    });

    /**
     * A session whose roles all failed to normalise must not be let through by an
     * empty intersection reading as "no restriction".
     */
    it("refuses rather than allows when the session reports no roles at all", () => {
        mockAuth.mockReturnValue({ auth: { token: "t" }, roles: [], userRole: "" });

        gate(["ADMIN"]);

        expect(screen.getByTestId("navigate")).toHaveAttribute("data-denied", "none");
    });
});
