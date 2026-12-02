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
 * subscription to both services, which each keep their own row and fan out
 * independently. If the two servers were configured with different key pairs
 * only one of them could ever deliver, which is what the mismatch warning below
 * is for.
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
 * Reads the VAPID public key from whichever service has one. Both should carry
 * the same pair; when they do not, the browser can only ever be addressed by the
 * one whose key it subscribed with, so the mismatch is reported loudly.
 */
const resolveVapidKey = async () => {
  const read = async (fetcher) => {
    try {
      const { data } = await fetcher();
      return data?.configured && data.publicKey ? data.publicKey : null;
    } catch {
      return null;
    }
  };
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
 * Asks for permission, subscribes the browser and hands the subscription to
 * both backends. Returns a reason string when push could not be switched on at
 * all, which the UI shows instead of a dead toggle.
 */
export const enablePush = async () => {
  if (!isPushSupported()) {
    return { ok: false, reason: "unsupported" };
  }
  const key = await resolveVapidKey();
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
    const results = await Promise.allSettled([registerNotificationPush(json), registerChatPush(json)]);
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
  // every later fan-out do useless work.
  await Promise.allSettled([removeNotificationPush(json.endpoint), removeChatPush(json.endpoint)]);
  await subscription.unsubscribe().catch(() => { });
};
