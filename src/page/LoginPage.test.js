import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "../i18n";
import api from "../api";
import LoginPage from "./LoginPage";

jest.mock("../api", () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
  pubApi: { get: jest.fn(), post: jest.fn() },
}));

jest.mock("../AuthContext", () => ({
  useAuth: () => ({ login: jest.fn(), logout: jest.fn() }),
}));

const mockNavigate = jest.fn();
jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ search: "", state: null }),
  Link: ({ children, to }) => <a href={to}>{children}</a>,
}));

// A plain function rather than jest.fn(): react-scripts turns on resetMocks, which
// would strip a mockImplementation before every test.
jest.mock("jsencrypt", () => ({
  __esModule: true,
  default: function JSEncryptMock() {
    return {
      setPublicKey: () => {},
      encrypt: () => "encrypted-password",
    };
  },
}));

const fillAndSubmit = (username, password) => {
  fireEvent.change(screen.getByLabelText(/^Username/), { target: { value: username } });
  fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));
};

beforeAll(async () => {
  await i18n.changeLanguage("en");
  // Pre-seeded so the page skips the RSA key fetch and goes straight to the login call.
  window.sessionStorage.setItem("publicKey", "test-public-key");
});

beforeEach(() => {
  jest.clearAllMocks();
});

afterAll(() => {
  window.sessionStorage.removeItem("publicKey");
});

describe("LoginPage error feedback", () => {
  it("shows the wrong-password error and keeps the typed username", async () => {
    api.post.mockRejectedValue({
      response: {
        status: 401,
        data: { code: "AUTH_001", message: "Invalid username or password" },
      },
    });

    render(<LoginPage />);
    fillAndSubmit("thachnn", "wrong-password");

    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/api/v1/auth/basic", expect.any(Object)));
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong username/password.");
    expect(screen.getByLabelText(/^Username/)).toHaveValue("thachnn");
  });

  it("shows account-not-found when no account owns the username", async () => {
    api.post.mockRejectedValue({
      response: {
        status: 404,
        data: { code: "AUTH_011", message: "Account not found" },
      },
    });

    render(<LoginPage />);
    fillAndSubmit("ghost", "whatever");

    expect(await screen.findByRole("alert")).toHaveTextContent("Account not found.");
  });

  it("keeps the deactivated-account explanation", async () => {
    api.post.mockRejectedValue({
      response: {
        status: 403,
        data: { code: "AUTH_009", message: "This account has been deactivated." },
      },
    });

    render(<LoginPage />);
    fillAndSubmit("micro01", "whatever");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This account has been deactivated. Please contact an administrator."
    );
  });

  it("falls back to the server message for an unknown error code", async () => {
    api.post.mockRejectedValue({
      response: {
        status: 400,
        data: { code: "AUTH_999", message: "Something went wrong on the server." },
      },
    });

    render(<LoginPage />);
    fillAndSubmit("micro01", "whatever");

    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong on the server.");
  });
});
