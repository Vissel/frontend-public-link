/* Service worker scope: `self` is the global here, and CRA's lint config only
   restricts it in application code, which is served by a window. */
/* eslint-disable no-restricted-globals */
/**
 * Service worker for background notifications.
 *
 * Two backends push here, both signing with the same VAPID key pair because a
 * browser holds exactly one subscription per service worker registration:
 *
 *   chat-app      a guest message,    payload kind "chat" (absent on older builds)
 *   publiclink-app a bell notification, payload kind "notification"
 *
 * The servers always send. This file is the only place that knows what the
 * administrator is actually looking at, and that split is deliberate: a server
 * cannot see window focus, and the page cannot run when the browser is closed,
 * so the decision belongs here.
 *
 * The two kinds differ on purpose. A chat message reaching a visible window is
 * already announced there - ChatNotifier chimes and toasts over its own event
 * stream - so raising an OS notification too would double it. A bell
 * notification has no in-page sound or toast at all, only a badge that fills on
 * the next 60s poll, so suppressing it would mean losing it entirely.
 */

const CHAT_PAGE = "/adminChat";
const NOTIFICATION_ICON = "/img/logo-3.png";

/* This worker intercepts no fetches and caches nothing, so a new version can
   take over from a page that is still open without any risk of serving it
   mismatched resources. Without skipWaiting the replacement waits until every
   tab is closed, which for a console an administrator leaves open for days
   means the new payload handling never arrives. The push subscription belongs
   to the registration rather than to the script, so it survives the swap and
   nobody has to enable notifications again. */
self.addEventListener("install", () => {
    self.skipWaiting();
});

self.addEventListener("activate", (event) => {
    event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
    let payload = {};
    try {
        payload = event.data ? event.data.json() : {};
    } catch {
        payload = {};
    }
    event.waitUntil(showIfNeeded(payload));
});

async function showIfNeeded(payload) {
    // chat-app does not send a kind yet; its payload is the only one carrying a
    // conversationUuid, and treating an unrecognised payload as chat keeps the
    // older, quieter behaviour rather than inventing a notification.
    const kind = payload.kind || (payload.conversationUuid ? "chat" : "notification");

    if (kind === "chat") {
        const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        const someoneIsLooking = clients.some(
            (client) => client.focused || client.visibilityState === "visible",
        );
        if (someoneIsLooking) {
            return;
        }
        const uuid = payload.conversationUuid || "unknown";
        await self.registration.showNotification(payload.title || "Chat", {
            body: payload.body || "",
            icon: NOTIFICATION_ICON,
            badge: NOTIFICATION_ICON,
            tag: `chat-${uuid}`,
            renotify: true,
            data: { url: `${CHAT_PAGE}?c=${encodeURIComponent(uuid)}` },
        });
        return;
    }

    await self.registration.showNotification(payload.title || "Public Link", {
        body: payload.body || "",
        icon: NOTIFICATION_ICON,
        badge: NOTIFICATION_ICON,
        // One tag per notification: two different ones stack instead of the second
        // swallowing the first. renotify stays off so a push-service retry replaces
        // silently rather than alerting twice for the same row.
        tag: payload.tag || "notification",
        data: { url: payload.url || "/" },
    });
}

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const url = (event.notification.data && event.notification.data.url) || "/";
    event.waitUntil(reveal(url));
});

/**
 * Prefer a window that is already open: opening a second one would start a
 * second chat event stream and split the unread state. The page picks the
 * target up from the message below.
 */
async function reveal(url) {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const path = String(url).split("?")[0];
    const existing = clients.find((client) => client.url.includes(path)) || clients[0];
    if (existing) {
        await existing.focus();
        existing.postMessage({ type: "app-navigate", url });
        return;
    }
    await self.clients.openWindow(url);
}
