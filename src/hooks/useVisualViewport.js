import { useEffect } from "react";

const HEIGHT_VAR = "--vvh";
const KEYBOARD_VAR = "--vkb";
const OFFSET_VAR = "--vot";

/**
 * Publishes the *visible* viewport to CSS custom properties on <html>.
 *
 * iOS Safari and Android Chrome shrink only the VISUAL viewport when the
 * on-screen keyboard opens: the layout viewport (and therefore 100vh / 100dvh
 * and every `position: fixed` element) keeps pointing behind the keyboard, so
 * a bottom-pinned chat composer or the action row of a centred dialog becomes
 * unreachable. Overlays that must stay visible size and offset themselves with
 * these variables instead:
 *
 *   --vvh  height of the band the visitor can actually see
 *   --vkb  height hidden by the keyboard below that band
 *   --vot  offset of that band from the top of the layout viewport
 *
 * All three have CSS fallbacks (100dvh / 0px), so browsers without
 * window.visualViewport - and jsdom in the tests - simply keep the old layout.
 * Pinch zoom is ignored on purpose: a zoomed page is not a keyboard, and
 * treating it as one would resize every overlay.
 */
const useVisualViewport = () => {
    useEffect(() => {
        const viewport = window.visualViewport;
        if (!viewport) return undefined;

        const root = document.documentElement;

        const sync = () => {
            const height = Math.round(viewport.height);
            const offsetTop = Math.round(viewport.offsetTop);
            // Only a keyboard can take layout height away while the page is at 1:1.
            const keyboard = viewport.scale === 1
                ? Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop))
                : 0;
            root.style.setProperty(HEIGHT_VAR, `${height}px`);
            root.style.setProperty(KEYBOARD_VAR, `${keyboard}px`);
            root.style.setProperty(OFFSET_VAR, `${offsetTop}px`);
            // Overlays that only need to dodge a keyboard (a dialog keeping its
            // action row reachable) key off this instead of a length, so they stay
            // centred while no keyboard is up.
            if (keyboard > 0) {
                root.dataset.keyboard = "open";
            } else {
                delete root.dataset.keyboard;
            }
        };

        sync();
        viewport.addEventListener("resize", sync);
        viewport.addEventListener("scroll", sync);
        window.addEventListener("resize", sync);
        window.addEventListener("orientationchange", sync);

        return () => {
            viewport.removeEventListener("resize", sync);
            viewport.removeEventListener("scroll", sync);
            window.removeEventListener("resize", sync);
            window.removeEventListener("orientationchange", sync);
            root.style.removeProperty(HEIGHT_VAR);
            root.style.removeProperty(KEYBOARD_VAR);
            root.style.removeProperty(OFFSET_VAR);
            delete root.dataset.keyboard;
        };
    }, []);
};

export default useVisualViewport;
