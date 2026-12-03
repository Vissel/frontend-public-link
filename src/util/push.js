import { pubApi } from "../api";
import {
  fetchVapidPublicKey as fetchChatVapidPublicKey,
  registerPushSubscription as registerChatPush,
  removePushSubscription as removeChatPush,
} from "../api/chatApi";

/**
 * Browser push wiring.
 *
 * Two backends can push to this browser - publiclink-app for the notification
 * bell, chat-app for guest messages - but a browser keeps exactly ONE push
 * subscription per service worker registration, bound to the VAPID key it was
 * created with. So this module subscribes once and then hands the same
 * subscription to the backends the caller asked for, which each keep their own
 * row and fan out independently.
 *
 * They are not symmetric. publiclink-app targets only the usernames a
 * notification was addressed to, so every signed-in user may subscribe. chat-app
 * fans out to every stored subscription, so only an administrator may, and
 * `includeChat` is the caller's way of saying which it is.
 *
 * Everything here degrades quietly: an unsupported browser, a denied permission
 * or a server without VAPID keys simply means no background notification, while
 * the in-page chime, the bell badge and the console itself keep working.
 */

const SW_PATH = `${process.env.PUBLIC_URL || ""}/push-sw.js`;

const fetchNotificationVapidPublicKey = () => pubApi.get("/api/v1/seller/push/vapid-public-key");
const registerNotificationPush = (payload) => pubApi.post("/api/v1/seller/push/subscribe", payload);
const removeNotificationPush = (endpoint) =>
  pubApi.post("/api/v1/seller/push/unsubscribe", { endpoint });

/** VAPID keys are base64url; PushManager wants the raw bytes. */
const urlBase64ToUint8Array = (base64String) => {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
};

/**
 * Service workers - and therefore push - exist only in a secure context:
 * https, or the http://localhost / 127.0.0.1 special case. On any other plain
 * http origin the browser does not expose navigator.serviceWorker at all, so
 * "PushManager" is not in window either and the support probe below fails. That
 * is indistinguishable from an old browser unless it is checked first, which is
 * how a LAN QA address ends up blamed on Safari, Firefox and Android Chrome at
 * once.
 *
 * Treated as secure when the property is absent (older engines, jsdom) so the
 * probe never invents a failure it cannot prove.
 */
const isSecureOrigin = () =>
  typeof window === "undefined" || window.isSecureContext !== false;

export const isPushSupported = () =>
  typeof window !== "undefined" && "PushManager" in window && "serviceWorker" in navigator && "Notification" in window;

/**
 * Always calls register(), even when a registration already exists: registering
 * the same scope with a new script URL is how the browser picks up a renamed or
 * updated worker, and a getRegistration()-first shortcut would leave anybody
 * who visited before the rename running the old script forever. The browser
 * byte-compares the file, so this is a no-op when nothing changed.
 */
const getRegistration = async () => {
  if (!isPushSupported()) {
    return null;
  }
  try {
    return await navigator.serviceWorker.register(SW_PATH);
  } catch {
    // An insecure origin (plain http on a LAN address) throws here; there is
    // nothing to register and no push to be had.
    try {
      return await navigator.serviceWorker.getRegistration();
    } catch {
      return null;
    }
  }
};

export const registerPushServiceWorker = getRegistration;

/** "subscribed" | "denied" | "unsupported" | "idle" */
export const getPushState = async () => {
  if (!isPushSupported()) {
    return "unsupported";
  }
  const registration = await getRegistration();
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  if (subscription) {
    return "subscribed";
  }
  return Notification.permission === "denied" ? "denied" : "idle";
};

/**
 * Reads the VAPID public key from the services this browser will actually
 * register with.
 * <p>
 * Only an administrator's browser is handed to chat-app, so only an
 * administrator needs chat-app's key. Asking for it on behalf of a seller would
 * be pointless (the gateway refuses the registration) and, worse, would let
 * chat-app's key win the fallback below and produce a subscription that
 * publiclink-app cannot sign for.
 */
const resolveVapidKey = async ({ includeChat }) => {
  const read = async (fetcher) => {
    try {
      const { data } = await fetcher();
      return data?.configured && data.publicKey ? data.publicKey : null;
    } catch {
      return null;
    }
  };
  if (!includeChat) {
    return read(fetchNotificationVapidPublicKey);
  }
  const [notificationKey, chatKey] = await Promise.all([
    read(fetchNotificationVapidPublicKey),
    read(fetchChatVapidPublicKey),
  ]);
  if (notificationKey && chatKey && notificationKey !== chatKey) {
    console.warn(
      "publiclink-app and chat-app are configured with different VAPID keys; " +
      "only one of them can deliver push to this browser.",
    );
  }
  return notificationKey || chatKey;
};

/**
 * Asks for permission, subscribes the browser and hands the subscription to the
 * backends that should hear about it. Returns a reason string when push could
 * not be switched on at all, which the UI shows instead of a dead toggle.
 *
 * @param includeChat register with chat-app as well. Administrators only:
 *   chat-app fans a guest message out to EVERY stored subscription without
 *   filtering by recipient, so a seller's browser subscribed there would
 *   receive other people's customer conversations. The gateway refuses that
 *   registration for a non-admin token too, which is why asking for chat-app's
 *   key for a seller would only produce a subscription nothing can sign for.
 */
export const enablePush = async ({ includeChat = false } = {}) => {
  if (!isSecureOrigin()) {
    return { ok: false, reason: "insecure" };
  }
  if (!isPushSupported()) {
    return { ok: false, reason: "unsupported" };
  }
  const key = await resolveVapidKey({ includeChat });
  if (!key) {
    return { ok: false, reason: "notConfigured" };
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return { ok: false, reason: "denied" };
  }

  const registration = await getRegistration();
  if (!registration) {
    return { ok: false, reason: "unsupported" };
  }
  try {
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key),
    });
    const json = subscription.toJSON();
    // Each backend is independent: one being down or unconfigured must not
    // switch off the channel the other one provides.
    const registrations = includeChat
      ? [registerNotificationPush(json), registerChatPush(json)]
      : [registerNotificationPush(json)];
    const results = await Promise.allSettled(registrations);
    if (!results.some((result) => result.status === "fulfilled")) {
      return { ok: false, reason: "unsupported" };
    }
    return { ok: true, partial: results.some((result) => result.status === "rejected") };
  } catch (error) {
    console.warn("Push subscription failed", error);
    return { ok: false, reason: "unsupported" };
  }
};

export const disablePush = async () => {
  const registration = await getRegistration();
  if (!registration) {
    return;
  }
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    return;
  }
  const json = subscription.toJSON();
  // Tell both servers first: a stale endpoint only ever answers 410 and makes
  // every later fan-out do useless work. A non-admin gets 403 from chat-app and
  // that rejection is expected, so it must not stop the local unsubscribe.
  await Promise.allSettled([removeNotificationPush(json.endpoint), removeChatPush(json.endpoint)]);
  await subscription.unsubscribe().catch(() => { });
};
