import React from "react";
import { render, act } from "@testing-library/react";
import { AuthProvider, useAuth } from "./AuthContext";
import { AUTH_ENVELOPE_KEY, getStoredAuth } from "./authStorage";

// AuthContext posts the logout call with axios directly; the axios ESM entry is not
// transformable under jest, so stub it (jest.mock is hoisted above the imports, and the
// recursion under test is unrelated to the network call itself).
jest.mock("axios", () => ({ post: jest.fn(() => Promise.resolve({ data: "" })) }));

function Probe() {
  const { isAuthenticated, username } = useAuth();
  return <div data-testid="probe">{isAuthenticated ? username : "anon"}</div>;
}

// A JWT whose exp is in the past, so getStoredAuth flags it expired.
const expiredJwt = `h.${btoa(JSON.stringify({ exp: 1 })).replace(/=+$/, "")}.s`;

const plantExpiredSession = (generation) => {
  window.localStorage.setItem(
    AUTH_ENVELOPE_KEY,
    JSON.stringify({
      schema: 1,
      generation,
      revision: 0,
      status: "authenticated",
      loginTime: "1",
      username: "u1",
      userRole: "seller",
      roles: ["seller"],
      token: expiredJwt,
      refreshToken: "",
      expiresAt: 1000,
    })
  );
};

/**
 * clearAuthStorage dispatches AUTH_STATE_EVENT; AuthContext listens for it and
 * re-reads storage. If re-reading a signed-out (or already-expired-and-cleared)
 * session triggered ANOTHER clear, the two would call each other through the event
 * bus until the stack overflowed. An expired session must clear exactly once.
 */
describe("AuthContext expiry does not recurse through the auth event", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("clears an expired authenticated session exactly once", () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    const before = getStoredAuth().generation;
    plantExpiredSession(before);

    const errors = [];
    const onError = (event) => errors.push(String(event?.message || event?.error || ""));
    window.addEventListener("error", onError);

    let thrown = null;
    try {
      act(() => {
        window.dispatchEvent(new Event("auth-state-changed"));
      });
    } catch (e) {
      thrown = e;
    } finally {
      window.removeEventListener("error", onError);
    }

    expect(thrown).toBeNull();
    expect(errors.filter((m) => /Maximum call stack/i.test(m))).toHaveLength(0);

    // Exactly one tombstone generation bump, and the session is signed out.
    expect(getStoredAuth().generation).toBe(before + 1);
    expect(getStoredAuth().isAuthenticated).toBe(false);
  });

  it("re-dispatching on an already-signed-out session does not clear again", () => {
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>
    );
    const settled = getStoredAuth().generation;

    act(() => {
      window.dispatchEvent(new Event("auth-state-changed"));
      window.dispatchEvent(new Event("auth-state-changed"));
    });

    // No authenticated session present, so nothing is cleared and generation is stable.
    expect(getStoredAuth().generation).toBe(settled);
  });
});
