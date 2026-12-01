import { act, renderHook } from "@testing-library/react";
import usePolling from "./usePolling";

const setVisibility = (value) => {
    Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value,
    });
    document.dispatchEvent(new Event("visibilitychange"));
};

describe("usePolling", () => {
    beforeEach(() => {
        jest.useFakeTimers();
        setVisibility("visible");
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it("refreshes on the interval, pauses while hidden, and catches up on return", async () => {
        const callback = jest.fn().mockResolvedValue(undefined);
        const { unmount } = renderHook(() => usePolling(callback, 1000, true));

        await act(async () => {
            jest.advanceTimersByTime(1000);
        });
        expect(callback).toHaveBeenCalledTimes(1);

        act(() => setVisibility("hidden"));
        await act(async () => {
            jest.advanceTimersByTime(5000);
        });
        expect(callback).toHaveBeenCalledTimes(1);

        await act(async () => {
            setVisibility("visible");
        });
        expect(callback).toHaveBeenCalledTimes(2);

        unmount();
    });

    it("never overlaps a slow refresh", async () => {
        let release;
        const callback = jest.fn(() => new Promise((resolve) => {
            release = resolve;
        }));
        const { unmount } = renderHook(() => usePolling(callback, 1000, true));

        await act(async () => {
            jest.advanceTimersByTime(3000);
        });
        expect(callback).toHaveBeenCalledTimes(1);

        await act(async () => {
            release();
        });
        await act(async () => {
            jest.advanceTimersByTime(1000);
        });
        expect(callback).toHaveBeenCalledTimes(2);

        unmount();
    });
});
