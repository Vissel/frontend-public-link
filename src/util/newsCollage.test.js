import { computeCollage } from "./newsCollage";

/**
 * The collage rules the post cards and the composer preview share: the grid
 * is decided by the image COUNT and the natural ORIENTATION captured at
 * upload, and every cell must carry a reserved aspect ratio (except the
 * stretched tall column of a three-portrait post, whose height comes from
 * the row tracks).
 */
const img = (widthPx, heightPx) => ({ widthPx, heightPx, uuid: `${widthPx}x${heightPx}` });

describe("computeCollage", () => {
    it("returns null without images", () => {
        expect(computeCollage([])).toBeNull();
        expect(computeCollage(null)).toBeNull();
    });

    it("single image keeps its own ratio inside sane bounds", () => {
        const wide = computeCollage([img(4000, 1000)]);
        expect(wide.kind).toBe("single");
        expect(parseFloat(wide.cells[0].aspect)).toBeCloseTo(16 / 9);

        const tall = computeCollage([img(100, 1000)]);
        expect(parseFloat(tall.cells[0].aspect)).toBeCloseTo(4 / 5);

        const square = computeCollage([img(500, 500)]);
        expect(parseFloat(square.cells[0].aspect)).toBeCloseTo(1);
    });

    it("single undecodable image (0x0) falls back to the wide default", () => {
        const layout = computeCollage([img(0, 0)]);
        expect(layout.cells[0].aspect).toBe(`${16 / 9}`);
    });

    it("two images: portrait pair gets tall cells, anything else landscape cells", () => {
        const bothPortrait = computeCollage([img(300, 400), img(300, 500)]);
        expect(bothPortrait.kind).toBe("duo");
        expect(bothPortrait.cells[0].aspect).toBe("3 / 4");

        const mixed = computeCollage([img(300, 400), img(400, 300)]);
        expect(mixed.cells[0].aspect).toBe("4 / 3");
    });

    it("three images: a wide leader takes the full top row", () => {
        const layout = computeCollage([img(400, 300), img(300, 300), img(300, 300)]);
        expect(layout.kind).toBe("trioWide");
        expect(layout.cells[0].gridColumn).toBe("1 / span 2");
        expect(layout.cells[0].aspect).toBe("16 / 9");
        expect(layout.cells[1].gridColumn).toBe("1");
        expect(layout.cells[2].gridColumn).toBe("2");
    });

    it("three images: a portrait leader spans both rows without its own ratio", () => {
        const layout = computeCollage([img(300, 400), img(400, 300), img(400, 300)]);
        expect(layout.kind).toBe("trioTall");
        expect(layout.cells[0].gridRow).toBe("1 / span 2");
        expect(layout.cells[0].aspect).toBeUndefined();
        expect(layout.cells[1].aspect).toBe("4 / 3");
    });

    it("four images form a balanced 2x2 grid of squares", () => {
        const layout = computeCollage([
            img(800, 200), img(100, 900), img(300, 300), img(300, 400),
        ]);
        expect(layout.kind).toBe("quad");
        expect(layout.cells).toHaveLength(4);
        layout.cells.forEach((cell) => expect(cell.aspect).toBe("1 / 1"));
    });
});
