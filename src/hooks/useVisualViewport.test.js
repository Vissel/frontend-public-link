import { act, renderHook } from "@testing-library/react";
import useVisualViewport from "./useVisualViewport";

/**
 * The hook mirrors window.visualViewport into CSS custom properties because
 * 100vh/100dvh keep pointing behind the on-screen keyboard on iOS Safari and
 * Android Chrome. jsdom has no visualViewport, so each test installs a fake one
 * and drives it by hand.
 */
const LAYOUT_HEIGHT = 800;

const installViewport = ({ height, offsetTop = 0, scale = 1 }) => {
    const listeners = {};
    const viewport = {
        height,
        offsetTop,
        scale,
        addEventListener: (type, fn) => {
            listeners[type] = fn;
        },
        removeEventListener: (type) => {
            delete listeners[type];
        },
    };
    Object.defineProperty(window, "visualViewport", {
        value: viewport,
        configurable: true,
        writable: true,
    });
    Object.defineProperty(window, "innerHeight", {
        value: LAYOUT_HEIGHT,
        configurable: true,
        writable: true,
    });

    return {
        listeners,
        /** Emulates the browser firing the event after the geometry changed. */
        change(next) {
            Object.assign(viewport, next);
            act(() => {
                listeners.resize();
            });
        },
    };
};

const varOf = (name) => document.documentElement.style.getPropertyValue(name);

const removeViewport = () => {
    delete window.visualViewport;
};

afterEach(() => {
    ["--vvh", "--vkb", "--vot"].forEach((name) => {
        document.documentElement.style.removeProperty(name);
    });
    delete document.documentElement.dataset.keyboard;
    removeViewport();
});

describe("useVisualViewport", () => {
    it("publishes the full layout height while no keyboard is up", () => {
        installViewport({ height: LAYOUT_HEIGHT });

        renderHook(() => useVisualViewport());

        expect(varOf("--vvh")).toBe(`${LAYOUT_HEIGHT}px`);
        expect(varOf("--vkb")).toBe("0px");
        expect(varOf("--vot")).toBe("0px");
        expect(document.documentElement.dataset.keyboard).toBeUndefined();
    });

    it("reports the keyboard height and flags it when the keyboard opens", () => {
        const viewport = installViewport({ height: LAYOUT_HEIGHT });

        renderHook(() => useVisualViewport());

        // The keyboard takes 380px of the layout viewport away.
        viewport.change({ height: 420 });

        expect(varOf("--vvh")).toBe("420px");
        expect(varOf("--vkb")).toBe("380px");
        expect(document.documentElement.dataset.keyboard).toBe("open");
    });

    it("subtracts the scrolled offset so the visible band is what is published", () => {
        const viewport = installViewport({ height: LAYOUT_HEIGHT });

        renderHook(() => useVisualViewport());

        viewport.change({ height: 400, offsetTop: 120 });

        // 800 layout - 120 scrolled past - 400 visible = 280 hidden below.
        expect(varOf("--vvh")).toBe("400px");
        expect(varOf("--vot")).toBe("120px");
        expect(varOf("--vkb")).toBe("280px");
    });

    it("treats a pinch zoom as a zoom and not as a keyboard", () => {
        const viewport = installViewport({ height: LAYOUT_HEIGHT });

        renderHook(() => useVisualViewport());

        viewport.change({ height: 400, scale: 2 });

        expect(varOf("--vkb")).toBe("0px");
        expect(document.documentElement.dataset.keyboard).toBeUndefined();
    });

    it("clears the variables and the listeners again on unmount", () => {
        const viewport = installViewport({ height: LAYOUT_HEIGHT });
        const { unmount } = renderHook(() => useVisualViewport());

        expect(Object.keys(viewport.listeners).length).toBeGreaterThan(0);

        unmount();

        expect(varOf("--vvh")).toBe("");
        expect(varOf("--vkb")).toBe("");
        expect(varOf("--vot")).toBe("");
        expect(document.documentElement.dataset.keyboard).toBeUndefined();
        expect(Object.keys(viewport.listeners)).toHaveLength(0);
    });

    it("does nothing at all where visualViewport is missing", () => {
        removeViewport();

        const { unmount } = renderHook(() => useVisualViewport());

        expect(varOf("--vvh")).toBe("");

        unmount();

        expect(varOf("--vvh")).toBe("");
        expect(document.documentElement.dataset.keyboard).toBeUndefined();
    });
});
