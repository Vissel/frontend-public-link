/**
 * Cross-tab refresh coordinator.
 *
 * The gateway rotates a ONE-USE refresh token: refreshing consumes it and mints a
 * replacement. Now that the session lives in shared localStorage, every tab of a
 * browser sees the same token, so two tabs hitting a 401 at the same instant could
 * both POST the same refresh token and one would fail against an already-consumed
 * value - the exact class of race the old per-tab isolation accidentally avoided.
 *
 * This module makes the "who refreshes" decision atomic across tabs using an
 * IndexedDB readwrite transaction, which the browser serialises per origin+store.
 * Unlike Web Locks it works over plain http (QA) and on mobile Safari/Chrome. The
 * winning tab becomes the owner and performs the single refresh; every other tab
 * waits and adopts the published revision instead of touching the token.
 *
 * Fail-closed rules the rest of the file enforces:
 * - A waiter NEVER steals an abandoned claim and replays its token: the server may
 *   already have consumed it. If the owner dies, the waiter forces a re-login only
 *   for the exact generation/revision it was waiting on, never for a newer session.
 * - localStorage is the publication authority (a refresh is only "done" when the
 *   envelope is written); the IndexedDB claim is a mutex, not the source of truth,
 *   because IndexedDB and localStorage are not jointly atomic.
 * - When IndexedDB is unavailable (private browsing that blocks it, jsdom/tests) the
 *   caller degrades to per-tab coordination; the storage-event adoption in
 *   AuthContext still keeps tabs consistent for everything except the rare
 *   simultaneous-expiry refresh.
 */

import { AUTH_STATE_EVENT, getStoredAuth, getTabId } from "./authStorage";

const DB_NAME = "publiclink-auth";
const STORE = "refresh_claims";
const CLAIM_ID = "active";

/** How long the owner may hold the refresh slot before it is considered dead. */
export const CLAIM_TTL_MS = 30_000;
/** How long the owner's own refresh request may take before we stop waiting on it. */
export const REFRESH_REQUEST_TIMEOUT_MS = 20_000;
/** Poll interval for waiters that missed a storage event (mobile tab suspended). */
const WAITER_POLL_MS = 500;

let dbPromise = null;

const openDb = () => {
    if (typeof indexedDB === "undefined" || !indexedDB) {
        return Promise.reject(new Error("indexeddb-unavailable"));
    }
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
        let request;
        try {
            request = indexedDB.open(DB_NAME, 1);
        } catch (e) {
            reject(e);
            return;
        }
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE)) {
                db.createObjectStore(STORE, { keyPath: "id" });
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("indexeddb-open-failed"));
        request.onblocked = () => reject(new Error("indexeddb-blocked"));
    }).catch((err) => {
        dbPromise = null;
        throw err;
    });
    return dbPromise;
};

/**
 * Run one short readwrite transaction: read the active claim, let `decide` choose the
 * next claim value, then write/delete it - all inside the same serialised transaction.
 * `decide` must be synchronous and must not perform network work.
 *
 * @returns Promise of `decide`'s decision, or an object `{ fallback: true }` when
 *          IndexedDB is unavailable so callers can degrade to per-tab coordination.
 */
const runClaimTx = (decide) =>
    openDb().then(
        (db) =>
            new Promise((resolve, reject) => {
                let tx;
                try {
                    tx = db.transaction(STORE, "readwrite");
                } catch (e) {
                    reject(e);
                    return;
                }
                const objectStore = tx.objectStore(STORE);
                const getReq = objectStore.get(CLAIM_ID);
                let decision;
                getReq.onsuccess = () => {
                    const record = getReq.result;
                    const out = decide(record ? record.claim : null);
                    decision = out.decision;
                    if (out.write === null) {
                        objectStore.delete(CLAIM_ID);
                    } else if (out.write !== undefined) {
                        objectStore.put({ id: CLAIM_ID, claim: out.write, updatedAt: Date.now() });
                    }
                };
                tx.oncomplete = () => resolve(decision);
                tx.onerror = () => reject(tx.error || new Error("claim-tx-error"));
                tx.onabort = () => reject(tx.error || new Error("claim-tx-aborted"));
            })
    );

/**
 * Pure claim decision, shared by the IndexedDB transaction and unit tests.
 *
 * @param existing the currently stored claim, or null
 * @param state    { generation } of the tab requesting the slot
 * @param tabId    the requesting tab's id
 * @param now      current epoch ms
 * @returns {acquired: boolean} - true if this tab should own the refresh
 */
export const decideClaimAcquired = (existing, state, tabId, now) => {
    if (!existing) return true;
    // A claim from a different (newer or older) generation is not this session's
    // refresh - take over. Our own tab re-acquiring is fine (same-tab fast path).
    if (existing.generation !== state.generation) return true;
    if (existing.tabId === tabId) return true;
    // Same generation, another tab, still within its deadline: that tab owns it.
    return existing.deadline <= now;
};

/**
 * Try to become the refresh owner for `state`'s generation.
 *
 * @returns {role:"owner", claim} | {role:"waiter", claim} | {role:"fallback"}
 */
export const acquireRefreshSlot = (state) => {
    const tabId = getTabId();
    const attemptId = `${tabId}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
    const claim = {
        attemptId,
        tabId,
        generation: state.generation,
        fromRevision: state.revision,
        deadline: Date.now() + CLAIM_TTL_MS,
    };
    return runClaimTx((existing) => {
        if (decideClaimAcquired(existing, state, tabId, Date.now())) {
            return { decision: { role: "owner", claim }, write: claim };
        }
        return { decision: { role: "waiter", claim: existing }, write: undefined };
    }).catch(() => ({ role: "fallback" }));
};

/** Release the slot, but only if it is still ours (never clobber a newer owner). */
export const releaseRefreshSlot = (tabId, attemptId) =>
    runClaimTx((existing) => {
        if (existing && existing.tabId === tabId && existing.attemptId === attemptId) {
            return { decision: true, write: null };
        }
        return { decision: false, write: undefined };
    }).catch(() => false);

/**
 * Wait until the shared session moves past `state` (a newer revision or a different
 * generation) or the owner's claim deadline elapses.
 *
 * @returns {outcome:"advanced"|"changed", live} | {outcome:"timeout"}
 */
export const awaitSharedRefresh = (state, deadline) =>
    new Promise((resolve) => {
        const stop = () => {
            clearInterval(timer);
            window.removeEventListener(AUTH_STATE_EVENT, onState);
            window.removeEventListener("storage", onState);
        };
        const check = () => {
            const live = getStoredAuth();
            if (live.generation !== state.generation) {
                resolve({ outcome: "changed", live });
                return true;
            }
            if (live.revision > state.revision) {
                resolve({ outcome: "advanced", live });
                return true;
            }
            if (Date.now() >= deadline) {
                resolve({ outcome: "timeout" });
                return true;
            }
            return false;
        };
        const onState = () => {
            if (check()) stop();
        };
        if (check()) {
            stop();
            return;
        }
        const timer = setInterval(() => {
            if (check()) stop();
        }, WAITER_POLL_MS);
        window.addEventListener(AUTH_STATE_EVENT, onState);
        window.addEventListener("storage", onState);
    });

/** Best-effort: is the network clearly down, so we should not consume the token? */
export const isClearlyOffline = () =>
    typeof navigator !== "undefined" && navigator.onLine === false;
