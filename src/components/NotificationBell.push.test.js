import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "../i18n";
import NotificationBell from "./NotificationBell";

let mockRole = "admin";

jest.mock("../AuthContext", () => ({
    useAuth: () => ({ username: "user-1", userRole: mockRole }),
}));

jest.mock("../api", () => ({
    pubApi: {
        get: jest.fn().mockResolvedValue({ data: [] }),
        post: jest.fn().mockResolvedValue({ data: {} }),
    },
}));

const mockEnablePush = jest.fn();
const mockDisablePush = jest.fn();
const mockGetPushState = jest.fn();

jest.mock("../util/push", () => ({
    enablePush: (...args) => mockEnablePush(...args),
    disablePush: (...args) => mockDisablePush(...args),
    getPushState: (...args) => mockGetPushState(...args),
}));

/**
 * The switch is the only way to turn push on, so a crash inside its handler
 * would silently cost every administrator their notifications. React 19 reports
 * handler errors asynchronously, which makes expect(...).toThrow() vacuous -
 * the window "error" events are collected instead.
 */
const collectWindowErrors = () => {
    const errors = [];
    const listener = (event) => errors.push(event.error || event.message);
    window.addEventListener("error", listener);
    return {
        errors,
        stop: () => window.removeEventListener("error", listener),
    };
};

const openPopover = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    await screen.findByText("No notifications yet.");
};

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    mockRole = "admin";
    mockEnablePush.mockReset();
    mockDisablePush.mockReset();
    mockGetPushState.mockReset().mockResolvedValue("idle");
});

describe("NotificationBell push switch", () => {
    // Proves the collector above actually fires in this environment: without
    // this, every toHaveLength(0) assertion below would pass just as happily if
    // the listener never saw anything.
    it("detects a handler crash", async () => {
        const Boom = () => (
            <button
                type="button"
                onClick={() => {
                    throw new Error("handler exploded");
                }}
            >
                boom
            </button>
        );
        render(<Boom />);
        const tracker = collectWindowErrors();
        fireEvent.click(screen.getByRole("button", { name: "boom" }));
        await waitFor(() => expect(tracker.errors.length).toBeGreaterThan(0));
        tracker.stop();
    });

    it("is offered to sellers, and registers only the bell for them", async () => {
        // Sellers own "plan activated", booking and admin-message notifications,
        // so they need the switch - but never a chat-app registration.
        mockRole = "seller";
        mockEnablePush.mockResolvedValue({ ok: true, partial: false });
        render(<NotificationBell />);
        await openPopover();

        fireEvent.click(screen.getByRole("button", { name: "Turn on device notifications" }));

        await screen.findByRole("button", { name: "Turn off device notifications" });
        expect(mockEnablePush).toHaveBeenCalledWith({ includeChat: false });
    });

    it("explains an unconfigured server instead of looking like a dead toggle", async () => {
        mockEnablePush.mockResolvedValue({ ok: false, reason: "notConfigured" });
        render(<NotificationBell />);
        await openPopover();

        const tracker = collectWindowErrors();
        fireEvent.click(screen.getByRole("button", { name: "Turn on device notifications" }));

        await screen.findByText("Push is not configured on the server yet.");
        expect(tracker.errors).toHaveLength(0);
        tracker.stop();
        // Refused, so the switch must still read as off.
        expect(
            screen.getByRole("button", { name: "Turn on device notifications" }),
        ).toBeInTheDocument();
    });

    it("points an iPhone at the Home Screen when the browser cannot do push", async () => {
        mockEnablePush.mockResolvedValue({ ok: false, reason: "unsupported" });
        render(<NotificationBell />);
        await openPopover();

        fireEvent.click(screen.getByRole("button", { name: "Turn on device notifications" }));

        await screen.findByText(/add the site to the Home Screen first/i);
    });

    it("names HTTPS, not the browser, when the page is served over plain HTTP", async () => {
        // The LAN QA address (http://192.168.x.x) is the most common way to land
        // here: it is not a secure context, so every browser looks unsupported.
        mockEnablePush.mockResolvedValue({ ok: false, reason: "insecure" });
        render(<NotificationBell />);
        await openPopover();

        fireEvent.click(screen.getByRole("button", { name: "Turn on device notifications" }));

        await screen.findByText(/need an HTTPS connection/i);
        expect(screen.queryByText(/This browser cannot receive push notifications/i)).not.toBeInTheDocument();
    });

    it("turns off a subscription that is already registered", async () => {
        mockGetPushState.mockResolvedValue("subscribed");
        mockDisablePush.mockResolvedValue(undefined);
        render(<NotificationBell />);
        await waitFor(() => expect(mockGetPushState).toHaveBeenCalled());
        await openPopover();

        const tracker = collectWindowErrors();
        fireEvent.click(screen.getByRole("button", { name: "Turn off device notifications" }));

        await waitFor(() => expect(mockDisablePush).toHaveBeenCalledTimes(1));
        await screen.findByRole("button", { name: "Turn on device notifications" });
        expect(tracker.errors).toHaveLength(0);
        tracker.stop();
    });

    it("reflects a successful enable on the switch, and asks for chat as an admin", async () => {
        mockEnablePush.mockResolvedValue({ ok: true, partial: false });
        render(<NotificationBell />);
        await openPopover();

        fireEvent.click(screen.getByRole("button", { name: "Turn on device notifications" }));

        await screen.findByRole("button", { name: "Turn off device notifications" });
        expect(mockEnablePush).toHaveBeenCalledWith({ includeChat: true });
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
});
