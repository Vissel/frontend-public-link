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

const VAPID_PUBLIC_KEY_LENGTH = 65;
const UNCOMPRESSED_POINT_PREFIX = 0x04;

/**
 * The key, decoded, or null when it cannot be a VAPID public key.
 *
 * A VAPID public key is one uncompressed P-256 point: exactly 65 bytes, first
 * byte 0x04. Anything else - the private key pasted into the public slot, a
 * value cut short by the env file parser, a file path instead of a key - makes
 * pushManager.subscribe() reject with InvalidAccessError on Chrome, Firefox and
 * Safari alike. The browser is right to refuse; only the server is wrong, but
 * the refusal arrives looking like a browser problem. Checking the shape here
 * lets the UI say which side is broken.
 */
const decodeApplicationServerKey = (key) => {
  let bytes;
  try {
    bytes = urlBase64ToUint8Array(key);
  } catch {
    return null;
  }
  if (bytes.length !== VAPID_PUBLIC_KEY_LENGTH || bytes[0] !== UNCOMPRESSED_POINT_PREFIX) {
    return null;
  }
  return bytes;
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

/**
 * A registration that is safe to subscribe on.
 *
 * {@code pushManager.subscribe()} rejects with InvalidStateError while the
 * worker is still installing - which is exactly the state right after the
 * chat-sw.js -> push-sw.js rename, when the new script has been fetched but has
 * not activated yet. Calling register() and subscribing immediately therefore
 * fails on a browser that is perfectly capable of push, and the failure reads
 * like "unsupported". {@code navigator.serviceWorker.ready} settles once an
 * active worker exists; the timeout only stops a wedged worker from hanging the
 * toggle, and leaves subscribe() to report the real error.
 */
const getActiveRegistration = async () => {
  const registration = await getRegistration();
  if (!registration || registration.active) {
    return registration;
  }
  const ready = navigator.serviceWorker.ready
    ? navigator.serviceWorker.ready.catch(() => null)
    : Promise.resolve(null);
  const settled = await Promise.race([
    ready,
    new Promise((resolve) => setTimeout(() => resolve(null), 5000)),
  ]);
  return settled || registration;
};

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

/** The subscription this browser already holds, if any. */
const currentSubscription = async (registration) => {
  try {
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
};

/**
 * Whether an existing subscription was created with this key.
 *
 * A browser keeps one subscription per registration, tied to the key it was
 * created with. Re-subscribing with a different key does not replace it - it
 * rejects with InvalidStateError - so a rotated VAPID pair silently bricks push
 * for every browser that had already enabled it. When the browser does not
 * expose the key, the existing subscription is kept rather than guessed away.
 */
const signedWithSameKey = (subscription, applicationServerKey) => {
  const existing = subscription.options && subscription.options.applicationServerKey;
  if (!existing) {
    return true;
  }
  const current = new Uint8Array(existing);
  if (current.length !== applicationServerKey.length) {
    return false;
  }
  for (let i = 0; i < current.length; i += 1) {
    if (current[i] !== applicationServerKey[i]) {
      return false;
    }
  }
  return true;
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
  // Before the permission prompt, not after: an unusable key means the
  // subscription can never succeed, and prompting for a doomed one is noise.
  const applicationServerKey = decodeApplicationServerKey(key);
  if (!applicationServerKey) {
    console.warn(
      "The VAPID public key from the server is not a P-256 public key " +
      `(${key.length} characters); nothing can be pushed with it`,
    );
    return { ok: false, reason: "badKey" };
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return { ok: false, reason: "denied" };
  }

  const registration = await getActiveRegistration();
  if (!registration) {
    return { ok: false, reason: "unsupported" };
  }

  let subscription = await currentSubscription(registration);
  if (subscription && !signedWithSameKey(subscription, applicationServerKey)) {
    // The stored subscription was created with a different VAPID pair, so this
    // server could never sign for it - and subscribe() refuses to replace it,
    // rejecting with InvalidStateError, which is indistinguishable from "this
    // browser cannot do push". Drop it and mint a fresh one.
    await subscription.unsubscribe().catch(() => { });
    subscription = null;
  }
  if (!subscription) {
    try {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    } catch (error) {
      // Permission is granted and PushManager exists, so this is the browser
      // refusing: a private window, a permission reset mid-flight, a push
      // service the profile cannot reach, or a profile with push messaging
      // switched off. Not the same thing as "unsupported", and saying so was
      // actively misleading. The error name is carried out so the notice can
      // name it - NotAllowedError, AbortError and InvalidStateError point at
      // completely different fixes.
      console.warn("The browser refused the push subscription", error);
      return { ok: false, reason: "blocked", error: (error && error.name) || "" };
    }
  } else {
    // Reusing an existing subscription still re-posts it to the backends, which
    // is what repairs a row lost with the database or never written because the
    // backend was not deployed at the time.
    console.info("Reusing the existing push subscription");
  }

  const json = subscription.toJSON();
  // Each backend is independent: one being down or unconfigured must not
  // switch off the channel the other one provides.
  const registrations = includeChat
    ? [registerNotificationPush(json), registerChatPush(json)]
    : [registerNotificationPush(json)];
  const results = await Promise.allSettled(registrations);
  const accepted = results.filter((result) => result.status === "fulfilled").length;
  if (accepted === 0) {
    // The browser did its half - it has a subscription and handed it over. A
    // zero here means the server side refused or was never deployed, which used
    // to surface as "this browser does not support notifications".
    console.warn("No backend accepted the push subscription", results.map(
      (result) => (result.status === "fulfilled"
        ? "ok"
        : result.reason?.response?.status ?? result.reason?.message ?? "rejected"),
    ));
    return { ok: false, reason: "server" };
  }
  return { ok: true, partial: accepted < registrations.length };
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
