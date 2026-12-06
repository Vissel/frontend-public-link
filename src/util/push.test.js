/**
 * enablePush/disablePush are the only place that knows one browser subscription
 * has to be handed to TWO backends, so the cases that matter are the ones where
 * the two disagree.
 */

// Every jest.mock below is hoisted over this import by babel-plugin-jest-hoist,
// so push.js resolves ../api and ../api/chatApi to the mocks.
import * as push from "./push";

const mockPubGet = jest.fn();
const mockPubPost = jest.fn();
const mockChatVapid = jest.fn();
const mockChatSubscribe = jest.fn();
const mockChatUnsubscribe = jest.fn();

jest.mock("../api", () => ({
    pubApi: {
        get: (...args) => mockPubGet(...args),
        post: (...args) => mockPubPost(...args),
    },
}));

jest.mock("../api/chatApi", () => ({
    fetchVapidPublicKey: (...args) => mockChatVapid(...args),
    registerPushSubscription: (...args) => mockChatSubscribe(...args),
    removePushSubscription: (...args) => mockChatUnsubscribe(...args),
}));

const mockSubscribe = jest.fn();
const mockGetSubscription = jest.fn();
const mockRegister = jest.fn();

const SUBSCRIPTION = {
    endpoint: "https://push.example/endpoint-1",
    keys: { p256dh: "p256dh-value", auth: "auth-value" },
};

const installBrowser = ({ permission = "granted", subscribeError = null, active = {} } = {}) => {
    mockSubscribe.mockReset().mockImplementation(async () => {
        if (subscribeError) {
            throw subscribeError;
        }
        return { toJSON: () => SUBSCRIPTION, unsubscribe: jest.fn().mockResolvedValue(undefined) };
    });
    mockGetSubscription.mockReset().mockResolvedValue(null);
    // `active` is what push.js checks before subscribing: a registration with no
    // active worker cannot be subscribed on yet.
    const registration = {
        active,
        pushManager: {
            subscribe: (...args) => mockSubscribe(...args),
            getSubscription: (...args) => mockGetSubscription(...args),
        },
    };
    mockRegister.mockReset().mockResolvedValue(registration);

    window.PushManager = function PushManager() { };
    window.Notification = {
        permission,
        requestPermission: jest.fn().mockResolvedValue(permission),
    };
    Object.defineProperty(navigator, "serviceWorker", {
        configurable: true,
        value: {
            register: (...args) => mockRegister(...args),
            getRegistration: async () => undefined,
            // Same registration, so the wait resolves onto something usable.
            ready: Promise.resolve(registration),
        },
    });
};

const removeBrowser = () => {
    delete window.PushManager;
    delete window.Notification;
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: undefined });
};

const vapid = (publicKey, configured = true) => ({ data: { publicKey, configured } });

// A real VAPID public key: one uncompressed P-256 point, 65 bytes, 87 base64url
// characters. The shape matters - push.js refuses anything else before it asks
// for permission, because a browser given a non-key rejects with
// InvalidAccessError and the failure reads like a browser limitation.
const KEY_B64 = "BJW3gci4kH5f0FuhD8ZwjT0Pm5OJPe_zRfN3yhVZXvdZAXECY3agPg56Sz_lJHhm74mOgv8T6DdTBz3pQeh_bz8";
// A second real key: what a rotated pair hands out.
const OTHER_KEY_B64 = "BAX8Rt4aOpLkEq04oz8xF6Ajy-6ulptOLx9zIIgo3dt70cokTSfzd64xtpPok9kkUz-iRM0no1itmpqw4DnaKuU";

/** The same bytes push.js builds, as what a subscription reports as its key. */
const keyBuffer = (base64url) => {
    // VAPID keys use the url alphabet, and atob only knows the plain one.
    const raw = window.atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) {
        bytes[i] = raw.charCodeAt(i);
    }
    return bytes.buffer;
};

/** A browser error carries its meaning in `name`, not in the message. */
const namedError = (name, message = name) => Object.assign(new Error(message), { name });

beforeEach(() => {
    jest.clearAllMocks();
    mockPubGet.mockResolvedValue(vapid(KEY_B64));
    mockChatVapid.mockResolvedValue(vapid(KEY_B64));
    mockPubPost.mockResolvedValue({ data: {} });
    mockChatSubscribe.mockResolvedValue({ data: {} });
    mockChatUnsubscribe.mockResolvedValue({ data: {} });
    installBrowser();
});

afterAll(removeBrowser);

describe("enablePush", () => {
    it("blames the origin, not the browser, when the page is not HTTPS", async () => {
        // http://192.168.x.x is not a secure context, so the browser hides
        // navigator.serviceWorker entirely - the support probe fails and the
        // reason would wrongly read "unsupported" for every browser tested.
        Object.defineProperty(window, "isSecureContext", { configurable: true, value: false });

        await expect(push.enablePush()).resolves.toEqual({ ok: false, reason: "insecure" });
        // Nothing must be touched: no key fetch, no permission prompt.
        expect(mockPubGet).not.toHaveBeenCalled();
        expect(window.Notification.requestPermission).not.toHaveBeenCalled();
        expect(mockSubscribe).not.toHaveBeenCalled();

        Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
    });

    it("reports unsupported when the browser has no PushManager", async () => {
        removeBrowser();
        await expect(push.enablePush()).resolves.toEqual({ ok: false, reason: "unsupported" });
        expect(mockSubscribe).not.toHaveBeenCalled();
        installBrowser();
    });

    it("reports notConfigured when neither backend has a VAPID key", async () => {
        mockPubGet.mockResolvedValue({ data: { publicKey: "", configured: false } });
        mockChatVapid.mockResolvedValue({ data: { publicKey: "", configured: false } });

        await expect(push.enablePush()).resolves.toEqual({ ok: false, reason: "notConfigured" });
        // Permission must not be requested for a server that cannot push: the
        // prompt is one-shot, and burning it on a misconfigured server leaves
        // the admin unable to enable it later without digging into settings.
        expect(window.Notification.requestPermission).not.toHaveBeenCalled();
    });

    it("reports notConfigured when both key endpoints are unreachable", async () => {
        mockPubGet.mockRejectedValue(new Error("network"));
        mockChatVapid.mockRejectedValue(new Error("network"));

        await expect(push.enablePush()).resolves.toEqual({ ok: false, reason: "notConfigured" });
    });

    it("reports denied when the administrator refuses permission", async () => {
        installBrowser({ permission: "denied" });
        await expect(push.enablePush()).resolves.toEqual({ ok: false, reason: "denied" });
        expect(mockSubscribe).not.toHaveBeenCalled();
    });

    it("registers only the bell backend for a non-admin by default", async () => {
        // chat-app fans a guest message out to every subscription without
        // filtering by recipient, so a seller's browser must never land there.
        await expect(push.enablePush()).resolves.toEqual({ ok: true, partial: false });

        expect(mockSubscribe).toHaveBeenCalledWith({
            userVisibleOnly: true,
            // The base64url key is decoded to raw bytes for PushManager.
            applicationServerKey: expect.any(Uint8Array),
        });
        expect(mockPubPost).toHaveBeenCalledWith("/api/v1/seller/push/subscribe", SUBSCRIPTION);
        expect(mockChatSubscribe).not.toHaveBeenCalled();
        // chat-app's key is not even consulted: the gateway would refuse the
        // registration, and its key must not win the fallback.
        expect(mockChatVapid).not.toHaveBeenCalled();
    });

    it("blames the server, not the browser, when the bell backend refuses a non-admin", async () => {
        // The browser subscribed fine; only the registry rejected it. Reporting
        // "unsupported" here sent the user chasing the wrong thing.
        mockPubPost.mockRejectedValue(new Error("500"));

        await expect(push.enablePush()).resolves.toEqual({ ok: false, reason: "server" });
    });

    it("hands the one subscription to both backends for an administrator", async () => {
        await expect(push.enablePush({ includeChat: true }))
            .resolves.toEqual({ ok: true, partial: false });

        expect(mockPubPost).toHaveBeenCalledWith("/api/v1/seller/push/subscribe", SUBSCRIPTION);
        expect(mockChatSubscribe).toHaveBeenCalledWith(SUBSCRIPTION);
    });

    it("stays on when only one backend accepts an administrator's subscription", async () => {
        // chat-app down or unconfigured must not switch off bell notifications.
        mockChatSubscribe.mockRejectedValue(new Error("503"));

        await expect(push.enablePush({ includeChat: true }))
            .resolves.toEqual({ ok: true, partial: true });
        expect(mockPubPost).toHaveBeenCalledWith("/api/v1/seller/push/subscribe", SUBSCRIPTION);
    });

    it("gives up when neither backend accepts an administrator's subscription", async () => {
        mockPubPost.mockRejectedValue(new Error("500"));
        mockChatSubscribe.mockRejectedValue(new Error("500"));

        await expect(push.enablePush({ includeChat: true }))
            .resolves.toEqual({ ok: false, reason: "server" });
    });

    it("falls back to the chat key for an administrator when only chat-app is configured", async () => {
        mockPubGet.mockResolvedValue({ data: { publicKey: "", configured: false } });
        mockChatVapid.mockResolvedValue(vapid(OTHER_KEY_B64));

        const result = await push.enablePush({ includeChat: true });
        expect(result.ok).toBe(true);
        expect(mockSubscribe).toHaveBeenCalled();
    });

    it("warns when the two backends were given different key pairs", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => { });
        mockPubGet.mockResolvedValue(vapid(KEY_B64));
        mockChatVapid.mockResolvedValue(vapid(OTHER_KEY_B64));

        // Only one of them can ever address this browser, so it must be loud.
        await push.enablePush({ includeChat: true });
        expect(warn).toHaveBeenCalledWith(expect.stringMatching(/different VAPID keys/));
        warn.mockRestore();
    });

    it("blames the server's key, not the browser, when it is not a P-256 public key", async () => {
        // What the private key in the public slot, or a truncated env value, looks
        // like: subscribe() would reject with InvalidAccessError on Chrome,
        // Firefox and Safari alike, and the notice would blame the browser.
        mockPubGet.mockResolvedValue(vapid("cHVibGljLWtleQ=="));

        await expect(push.enablePush()).resolves.toEqual({ ok: false, reason: "badKey" });
        // Doomed anyway, so the one-shot permission prompt must not be spent.
        expect(window.Notification.requestPermission).not.toHaveBeenCalled();
        expect(mockSubscribe).not.toHaveBeenCalled();
    });

    it("rejects a file path handed out as the push key", async () => {
        // The neighbouring RSA settings are paths, so this mistake is natural.
        mockPubGet.mockResolvedValue(vapid("/etc/publiclink/vapid.pub"));

        await expect(push.enablePush()).resolves.toEqual({ ok: false, reason: "badKey" });
        expect(mockSubscribe).not.toHaveBeenCalled();
    });

    it("reports blocked when subscribing itself throws, and names the browser error", async () => {
        installBrowser({ subscribeError: namedError("NotAllowedError", "permission denied") });

        // The name is the only thing that separates a private window from a
        // profile with push messaging disabled, so it must survive.
        await expect(push.enablePush())
            .resolves.toEqual({ ok: false, reason: "blocked", error: "NotAllowedError" });
    });

    it("waits for an active worker instead of failing on a fresh registration", async () => {
        // Right after a rename the new script is installed but not yet active,
        // and subscribe() rejects with InvalidStateError while that is true.
        installBrowser({ active: null });

        await expect(push.enablePush()).resolves.toEqual({ ok: true, partial: false });
        expect(mockSubscribe).toHaveBeenCalled();
    });

    it("reuses an existing subscription and re-posts it to the backends", async () => {
        // Re-posting repairs a server row that was never written (backend not
        // deployed, or the table reset) without disturbing the browser.
        const unsubscribe = jest.fn();
        mockGetSubscription.mockResolvedValue({
            toJSON: () => SUBSCRIPTION,
            options: { applicationServerKey: keyBuffer(KEY_B64) },
            unsubscribe,
        });

        await expect(push.enablePush()).resolves.toEqual({ ok: true, partial: false });
        expect(mockSubscribe).not.toHaveBeenCalled();
        expect(unsubscribe).not.toHaveBeenCalled();
        expect(mockPubPost).toHaveBeenCalledWith("/api/v1/seller/push/subscribe", SUBSCRIPTION);
    });

    it("replaces a subscription that was created with a different VAPID key", async () => {
        // subscribe() refuses to overwrite it (InvalidStateError), so a rotated
        // key pair would otherwise brick push for this browser forever.
        const unsubscribe = jest.fn().mockResolvedValue(undefined);
        mockGetSubscription.mockResolvedValue({
            toJSON: () => SUBSCRIPTION,
            options: { applicationServerKey: new Uint8Array(10).fill(7).buffer },
            unsubscribe,
        });

        await expect(push.enablePush()).resolves.toEqual({ ok: true, partial: false });
        expect(unsubscribe).toHaveBeenCalled();
        expect(mockSubscribe).toHaveBeenCalled();
    });
});

describe("getPushState", () => {
    it("reads the subscription off the registration", async () => {
        await expect(push.getPushState()).resolves.toBe("idle");

        mockGetSubscription.mockResolvedValue({ toJSON: () => SUBSCRIPTION });
        await expect(push.getPushState()).resolves.toBe("subscribed");
    });

    it("reports denied separately from idle", async () => {
        installBrowser({ permission: "denied" });
        await expect(push.getPushState()).resolves.toBe("denied");
    });
});

describe("disablePush", () => {
    it("tells both backends before unsubscribing locally", async () => {
        const unsubscribe = jest.fn().mockResolvedValue(undefined);
        mockGetSubscription.mockResolvedValue({ toJSON: () => SUBSCRIPTION, unsubscribe });

        await push.disablePush();

        expect(mockPubPost).toHaveBeenCalledWith("/api/v1/seller/push/unsubscribe", {
            endpoint: SUBSCRIPTION.endpoint,
        });
        expect(mockChatUnsubscribe).toHaveBeenCalledWith(SUBSCRIPTION.endpoint);
        expect(unsubscribe).toHaveBeenCalled();
    });

    it("does nothing when there is no subscription", async () => {
        mockGetSubscription.mockResolvedValue(null);
        await push.disablePush();
        expect(mockPubPost).not.toHaveBeenCalled();
        expect(mockChatUnsubscribe).not.toHaveBeenCalled();
    });

    it("still unsubscribes locally when a backend is unreachable", async () => {
        const unsubscribe = jest.fn().mockResolvedValue(undefined);
        mockGetSubscription.mockResolvedValue({ toJSON: () => SUBSCRIPTION, unsubscribe });
        mockPubPost.mockRejectedValue(new Error("network"));
        mockChatUnsubscribe.mockRejectedValue(new Error("network"));

        await push.disablePush();
        expect(unsubscribe).toHaveBeenCalled();
    });
});

describe("registerPushServiceWorker", () => {
    it("registers the worker every time so a renamed script is picked up", async () => {
        // getRegistration()-first would leave anybody who visited before the
        // chat-sw.js -> push-sw.js rename running the old script forever.
        mockGetSubscription.mockResolvedValue({ toJSON: () => SUBSCRIPTION });
        await push.registerPushServiceWorker();
        await push.registerPushServiceWorker();

        expect(mockRegister).toHaveBeenCalledTimes(2);
        expect(mockRegister).toHaveBeenCalledWith("/push-sw.js");
    });

    it("registers nothing on an insecure origin, where serviceWorker is absent", async () => {
        // Plain http on a LAN address: the browser does not expose the property
        // at all, so the caller must be told push is off rather than being
        // handed a half-registered worker.
        delete navigator.serviceWorker;
        await expect(push.registerPushServiceWorker()).resolves.toBeNull();
        await expect(push.getPushState()).resolves.toBe("unsupported");
        expect(mockRegister).not.toHaveBeenCalled();
        installBrowser();
    });
});
