import api from "./index";
import { AUTH_STATE_EVENT, clearAuthStorage, getStoredAuth, storeAuth } from "../authStorage";

// axios ships ESM only, which Jest cannot parse, so the module is replaced with a
// minimal client that still runs the real request/response interceptors wired in
// src/api/index.js. That is the code under test here.
jest.mock("axios", () => {
  const makeInstance = () => {
    const requestInterceptors = [];
    const responseInterceptors = [];
    const instance = (config) => {
      const prepared = requestInterceptors.reduce((acc, fn) => fn(acc), config);
      const adapter = prepared.adapter || instance.defaults.adapter;
      return Promise.resolve()
        .then(() => adapter(prepared))
        .then(
          (response) =>
            responseInterceptors.reduce((chain, pair) => chain.then(pair[0]), Promise.resolve(response)),
          (error) =>
            responseInterceptors.reduce(
              (chain, pair) => chain.then(pair[0], pair[1]),
              Promise.reject(error)
            )
        );
    };
    instance.defaults = {};
    instance.interceptors = {
      request: { use: (onFulfilled) => requestInterceptors.push(onFulfilled) },
      response: { use: (onFulfilled, onRejected) => responseInterceptors.push([onFulfilled, onRejected]) },
    };
    instance.get = (url, extra = {}) => instance({ url, method: "get", headers: {}, ...extra });
    instance.post = (url, data, extra = {}) => instance({ url, method: "post", data, headers: {}, ...extra });
    return instance;
  };
  return {
    __esModule: true,
    default: {
      create: makeInstance,
      post: () => Promise.resolve({ data: "" }),
    },
  };
});

/**
 * A rejected sign-in is a verdict on the submitted credentials, not an expired
 * session. Running the shared 401 handler on it used to bump the storage
 * generation, remount the app tree and wipe the login form - error message and
 * typed username included - so the visitor saw nothing after a wrong password.
 */
const authError = (config, status, data) => {
  const error = new Error(`Request failed with status code ${status}`);
  error.isAxiosError = true;
  error.config = config;
  error.response = { status, statusText: "Unauthorized", data, headers: {}, config };
  return error;
};

describe("401 handling around the login endpoint", () => {
  const originalAdapter = api.defaults.adapter;

  beforeEach(() => {
    clearAuthStorage();
  });

  afterEach(() => {
    api.defaults.adapter = originalAdapter;
    clearAuthStorage();
  });

  it("keeps the session state and generation untouched when a sign-in is rejected", async () => {
    storeAuth({
      token: "live-token",
      refreshToken: "",
      roles: ["SELLER"],
      userRole: "SELLER",
      username: "exists",
    });
    const before = getStoredAuth().generation;
    const events = [];
    const listener = () => events.push("changed");
    window.addEventListener(AUTH_STATE_EVENT, listener);

    api.defaults.adapter = (config) =>
      Promise.reject(authError(config, 401, { code: "AUTH_001", message: "Invalid username or password" }));

    let caught;
    try {
      await api.post("/api/v1/auth/basic", { username: "exists", encryptedPassword: "x" });
    } catch (error) {
      caught = error;
    }
    expect(caught?.response?.status).toBe(401);
    expect(caught?.response?.data?.message).toBe("Invalid username or password");

    window.removeEventListener(AUTH_STATE_EVENT, listener);
    expect(getStoredAuth().generation).toBe(before);
    expect(getStoredAuth().isAuthenticated).toBe(true);
    expect(events).toHaveLength(0);
  });

  it("still refuses to bump the generation when there is no session at all", async () => {
    const before = getStoredAuth().generation;
    api.defaults.adapter = (config) =>
      Promise.reject(authError(config, 401, { code: "AUTH_001", message: "Invalid username or password" }));

    await expect(api.post("/api/v1/auth/basic", {})).rejects.toMatchObject({
      response: { status: 401 },
    });

    expect(getStoredAuth().generation).toBe(before);
  });

  it("still ends an authenticated session when an ordinary protected request is rejected", async () => {
    storeAuth({
      token: "live-token",
      refreshToken: "",
      roles: ["SELLER"],
      userRole: "SELLER",
      username: "exists",
    });
    api.defaults.adapter = (config) =>
      Promise.reject(authError(config, 401, { code: "AUTH_002", message: "Invalid or expired token" }));

    await expect(api.get("/publiclink/admin/v1/anything")).rejects.toMatchObject({
      response: { status: 401 },
    });

    expect(getStoredAuth().isAuthenticated).toBe(false);
  });
});
