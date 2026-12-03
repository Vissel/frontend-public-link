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

const installBrowser = ({ permission = "granted", subscribeError = null } = {}) => {
    mockSubscribe.mockReset().mockImplementation(async () => {
        if (subscribeError) {
            throw subscribeError;
        }
        return { toJSON: () => SUBSCRIPTION, unsubscribe: jest.fn().mockResolvedValue(undefined) };
    });
    mockGetSubscription.mockReset().mockResolvedValue(null);
    mockRegister.mockReset().mockResolvedValue({
        pushManager: {
            subscribe: (...args) => mockSubscribe(...args),
            getSubscription: (...args) => mockGetSubscription(...args),
        },
    });

    window.PushManager = function PushManager() { };
    window.Notification = {
        permission,
        requestPermission: jest.fn().mockResolvedValue(permission),
    };
    Object.defineProperty(navigator, "serviceWorker", {
        configurable: true,
        value: { register: (...args) => mockRegister(...args), getRegistration: async () => undefined },
    });
};

const removeBrowser = () => {
    delete window.PushManager;
    delete window.Notification;
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: undefined });
};

const vapid = (publicKey, configured = true) => ({ data: { publicKey, configured } });

beforeEach(() => {
    jest.clearAllMocks();
    // A real base64url P-256 key is 87 chars; urlBase64ToUint8Array only needs
    // valid base64, and atob rejects the url alphabet, so use plain base64 here.
    mockPubGet.mockResolvedValue(vapid("cHVibGljLWtleQ=="));
    mockChatVapid.mockResolvedValue(vapid("cHVibGljLWtleQ=="));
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

    it("fails when the bell backend refuses a non-admin", async () => {
        // A seller has no other channel, so this must not be reported as on.
        mockPubPost.mockRejectedValue(new Error("500"));

        await expect(push.enablePush()).resolves.toEqual({ ok: false, reason: "unsupported" });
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
            .resolves.toEqual({ ok: false, reason: "unsupported" });
    });

    it("falls back to the chat key for an administrator when only chat-app is configured", async () => {
        mockPubGet.mockResolvedValue({ data: { publicKey: "", configured: false } });
        mockChatVapid.mockResolvedValue(vapid("Y2hhdC1rZXk="));

        const result = await push.enablePush({ includeChat: true });
        expect(result.ok).toBe(true);
        expect(mockSubscribe).toHaveBeenCalled();
    });

    it("warns when the two backends were given different key pairs", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => { });
        mockPubGet.mockResolvedValue(vapid("a2V5LW9uZQ=="));
        mockChatVapid.mockResolvedValue(vapid("a2V5LXR3bw=="));

        // Only one of them can ever address this browser, so it must be loud.
        await push.enablePush({ includeChat: true });
        expect(warn).toHaveBeenCalledWith(expect.stringMatching(/different VAPID keys/));
        warn.mockRestore();
    });

    it("reports unsupported when subscribing itself throws", async () => {
        installBrowser({ subscribeError: new Error("NotAllowedError") });
        await expect(push.enablePush()).resolves.toEqual({ ok: false, reason: "unsupported" });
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
