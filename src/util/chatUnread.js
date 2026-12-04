/**
 * Tiny store for the admin chat unread total.
 *
 * ChatNotifier owns the live stream and writes the number here; the account menu
 * reads it. A module store rather than a React context because the writer lives
 * outside the route tree and the readers are two unrelated components - and because
 * it survives a route change without remounting anything.
 *
 * The session is now shared across every tab of a browser, so the badge is scoped to
 * its OWNER (username + session generation), not the tab. Changing owner resets it to
 * zero, and a late write carrying a stale owner (a seedUnread that resolved after an
 * account switch) is dropped instead of painting one admin's unread count onto another.
 */

const STORAGE_KEY = "chat:unread-total";

let currentOwner = "";
let total = 0;
const listeners = new Set();

const readInitial = (ownerKey) => {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.owner !== ownerKey) return 0;
    const value = Number(parsed.total);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  } catch {
    return 0;
  }
};

const persist = () => {
  try {
    window.sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ owner: currentOwner, total })
    );
  } catch {
    /* storage disabled: the in-memory total still drives this tab */
  }
};

export const getUnreadTotal = () => total;

/**
 * Adopt a new owner. Called by ChatNotifier on mount with its username + generation.
 * A different owner resets the badge to zero (and discards the outgoing owner's
 * persisted value); the same owner keeps whatever it already had.
 */
export const setUnreadOwner = (ownerKey) => {
  const nextOwner = String(ownerKey || "");
  if (nextOwner === currentOwner) return;
  currentOwner = nextOwner;
  total = readInitial(nextOwner);
  persist();
  listeners.forEach((listener) => listener(total));
};

/**
 * Write the total. When `ownerKey` is supplied it must still be the current owner, so
 * an async completion from a superseded account cannot overwrite the live one.
 */
export const setUnreadTotal = (value, ownerKey) => {
  if (ownerKey != null && String(ownerKey || "") !== currentOwner) {
    return;
  }
  const next = Number(value) > 0 ? Math.floor(Number(value)) : 0;
  if (next === total) return;
  total = next;
  persist();
  listeners.forEach((listener) => listener(total));
};

export const subscribeUnread = (listener) => {
  listeners.add(listener);
  listener(total);
  return () => listeners.delete(listener);
};
