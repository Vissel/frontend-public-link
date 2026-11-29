/**
 * Collage layout of a post's 1..4 images, computed from the natural pixel
 * dimensions news-app captured at upload (widthPx/heightPx; 0 means the
 * server could not decode the format and the cell falls back to the
 * landscape default).
 *
 * The rules follow the common social-feed media grid (Twitter/Facebook
 * collages): every cell reserves its aspect-ratio so the card never reflows
 * while pictures load, orientation decides whether a multi-image post leads
 * with a wide row or a tall column, and the grid is expressed as plain CSS
 * grid properties the renderer pastes onto the cells.
 *
 * Pure and synchronous by design — the same function is used for the composer
 * preview (client-side dimensions) and the feed card, and it is unit-tested
 * without a DOM.
 */

const PORTRAIT = "3 / 4";
const LANDSCAPE = "4 / 3";
const WIDE = "16 / 9";
const SQUARE = "1 / 1";

/** widthPx/heightPx 0 (undecodable) counts as landscape, not portrait. */
const isPortrait = (image) => {
    const w = Number(image?.widthPx) || 0;
    const h = Number(image?.heightPx) || 0;
    return w > 0 && h > 0 && h > w;
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * Returns null for no images, otherwise:
 *   { kind, templateColumns, templateRows?, cells: [{ gridColumn, gridRow,
 *     aspect? }] }
 * aspect is a CSS aspect-ratio string; a cell without one stretches to the
 * row track (the tall left column of a three-portrait post).
 */
export const computeCollage = (images = []) => {
    const list = (images || []).filter(Boolean);
    if (list.length === 0) return null;

    if (list.length === 1) {
        const w = Number(list[0].widthPx) || 0;
        const h = Number(list[0].heightPx) || 0;
        const ratio = w > 0 && h > 0 ? clamp(w / h, 4 / 5, 16 / 9) : 16 / 9;
        return {
            kind: "single",
            templateColumns: "1fr",
            cells: [{ gridColumn: "1", gridRow: "1", aspect: `${ratio}` }],
        };
    }

    if (list.length === 2) {
        const aspect = isPortrait(list[0]) && isPortrait(list[1]) ? PORTRAIT : LANDSCAPE;
        return {
            kind: "duo",
            templateColumns: "1fr 1fr",
            cells: [
                { gridColumn: "1", gridRow: "1", aspect },
                { gridColumn: "2", gridRow: "1", aspect },
            ],
        };
    }

    if (list.length === 3) {
        if (!isPortrait(list[0])) {
            // First picture wide: full-width lead row, two cells underneath.
            return {
                kind: "trioWide",
                templateColumns: "1fr 1fr",
                templateRows: "auto auto",
                cells: [
                    { gridColumn: "1 / span 2", gridRow: "1", aspect: WIDE },
                    { gridColumn: "1", gridRow: "2", aspect: LANDSCAPE },
                    { gridColumn: "2", gridRow: "2", aspect: LANDSCAPE },
                ],
            };
        }
        // First picture tall: it spans both rows on the left (no own aspect —
        // its height comes from the two stacked cells on the right).
        return {
            kind: "trioTall",
            templateColumns: "1fr 1fr",
            templateRows: "auto auto",
            cells: [
                { gridColumn: "1", gridRow: "1 / span 2" },
                { gridColumn: "2", gridRow: "1", aspect: LANDSCAPE },
                { gridColumn: "2", gridRow: "2", aspect: LANDSCAPE },
            ],
        };
    }

    // Four (or more — the server caps at 4): a balanced 2x2 grid.
    return {
        kind: "quad",
        templateColumns: "1fr 1fr",
        templateRows: "auto auto",
        cells: [
            { gridColumn: "1", gridRow: "1", aspect: SQUARE },
            { gridColumn: "2", gridRow: "1", aspect: SQUARE },
            { gridColumn: "1", gridRow: "2", aspect: SQUARE },
            { gridColumn: "2", gridRow: "2", aspect: SQUARE },
        ],
    };
};
