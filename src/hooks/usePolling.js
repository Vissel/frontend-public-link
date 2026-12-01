import { useEffect, useRef } from "react";

/**
 * Runs `callback` on a fixed interval while the tab is visible.
 *
 * Sequential timers replace setInterval so a slow request can never stack a
 * second one on top of it, and a tab that comes back to the foreground
 * refreshes immediately instead of waiting for the next tick. Background tabs
 * skip both the timer callback and the refresh-on-return request.
 */
const usePolling = (callback, intervalMs, enabled = true) => {
    const callbackRef = useRef(callback);
    const runningRef = useRef(false);

    useEffect(() => {
        callbackRef.current = callback;
    }, [callback]);

    useEffect(() => {
        if (!enabled || !intervalMs) return undefined;

        let cancelled = false;
        let timer = null;

        const schedule = () => {
            timer = setTimeout(tick, intervalMs);
        };

        const tick = async () => {
            if (cancelled) return;
            if (document.visibilityState === "visible" && !runningRef.current) {
                runningRef.current = true;
                try {
                    await callbackRef.current?.();
                } catch (err) {
                    console.error("Polling refresh failed", err);
                } finally {
                    runningRef.current = false;
                }
            }
            if (!cancelled) schedule();
        };

        const onVisibilityChange = () => {
            if (document.visibilityState !== "visible") return;
            clearTimeout(timer);
            tick();
        };

        document.addEventListener("visibilitychange", onVisibilityChange);
        schedule();

        return () => {
            cancelled = true;
            clearTimeout(timer);
            document.removeEventListener("visibilitychange", onVisibilityChange);
        };
    }, [enabled, intervalMs]);
};

export default usePolling;
