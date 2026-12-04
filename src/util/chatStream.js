import { adminStreamUrl, fetchStreamTicket } from "../api/chatApi";

/**
 * The one administrator event stream per browser.
 *
 * Both the chat console and the background notifier need the same live feed, and
 * the backend counts subscribers on a shared sink - opening two streams would
 * double the traffic and make "is an admin watching" wrong. So this module owns
 * a single EventSource and fans its events out to whoever is listening.
 *
 * Reconnects with capped backoff, fetching a new ticket every attempt because
 * the backend consumes a ticket on first use.
 */

const EVENT_TYPES = ["message", "status", "typing", "conversation", "presence", "ping"];
const MAX_BACKOFF_MS = 30000;

const listeners = new Set();

let source = null;
let connected = false;
let wantOpen = false;
let backoffMs = 1000;
let reconnectTimer = 0;
// Invalidates in-flight work whenever the stream is torn down. Because the session is
// now shared across tabs, an account switch remounts ChatNotifier while a previous
// fetchStreamTicket() await is still pending; without this epoch that late ticket would
// open (or, via a stale onerror, close) the NEW account's stream. Every await/callback
// captures the epoch it started in and bails if it has moved on.
let streamEpoch = 0;

const emit = (event) => {
  listeners.forEach((listener) => {
    try {
      listener(event);
    } catch (error) {
      // One failing listener must not silence the feed for the others.
      console.warn("chat stream listener failed", error);
    }
  });
};

const closeSocket = () => {
  if (source) {
    source.close();
    source = null;
  }
  connected = false;
};

/** Tear the socket down and invalidate any ticket/reconnect still in flight. */
const resetStream = () => {
  streamEpoch += 1;
  window.clearTimeout(reconnectTimer);
  reconnectTimer = 0;
  closeSocket();
};

const scheduleReconnect = (epoch) => {
  if (!wantOpen || reconnectTimer || epoch !== streamEpoch) {
    return;
  }
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = 0;
    open();
  }, backoffMs);
  backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
};

async function open() {
  if (!wantOpen) {
    return;
  }
  const epoch = streamEpoch;
  let url = "";
  try {
    const { data } = await fetchStreamTicket();
    if (!wantOpen || epoch !== streamEpoch) {
      // Closed or switched accounts while the ticket was being fetched - discard it.
      return;
    }
    url = adminStreamUrl(data.ticket);
  } catch (error) {
    // No ticket means no JWT (or no network): retry quietly, the console still
    // works on its fallback poll.
    scheduleReconnect(epoch);
    return;
  }

  closeSocket();
  source = new EventSource(url);

  EVENT_TYPES.forEach((type) => {
    source.addEventListener(type, (event) => {
      if (epoch !== streamEpoch) {
        return;
      }
      let payload = null;
      try {
        payload = event.data && event.data !== "1" ? JSON.parse(event.data) : null;
      } catch {
        payload = null;
      }
      emit({ type, data: payload, lastEventId: event.lastEventId });
    });
  });

  source.onopen = () => {
    if (epoch !== streamEpoch) {
      return;
    }
    connected = true;
    backoffMs = 1000;
    emit({ type: "connect", data: null });
  };

  source.onerror = () => {
    if (epoch !== streamEpoch) {
      return;
    }
    closeSocket();
    emit({ type: "disconnect", data: null });
    scheduleReconnect(epoch);
  };
}

/** Adds a listener and opens the stream for the first one. */
export const subscribeAdminStream = (listener) => {
  listeners.add(listener);
  if (!wantOpen) {
    wantOpen = true;
    open();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      wantOpen = false;
      resetStream();
    }
  };
};

/** Lets the console decide whether it still needs its safety poll. */
export const isStreamConnected = () => connected;

/** Drops the stream on sign-out/account switch, so a new account never inherits it. */
export const closeAdminStream = () => {
  listeners.clear();
  wantOpen = false;
  resetStream();
};
