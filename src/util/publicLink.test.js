import { salePagePath } from "./publicLink";

describe("salePagePath", () => {
    it("maps a short link path to the in-app page route", () => {
        expect(salePagePath("/s/micro-one-cha-bo-hue-ab12cd34"))
            .toBe("/p/micro-one-cha-bo-hue-ab12cd34");
    });

    it("maps an absolute short link to the in-app page route", () => {
        expect(salePagePath("https://share-link.top/s/micro-one-ab12cd34"))
            .toBe("/p/micro-one-ab12cd34");
    });

    it("keeps the legacy token URL untouched", () => {
        expect(salePagePath("/publink?token=JWT")).toBe("/publink?token=JWT");
    });

    it("turns a bare minted token into the legacy page URL", () => {
        expect(salePagePath("JWT-TOKEN")).toBe("/publink?token=JWT-TOKEN");
    });

    it("returns null when the row carries no link", () => {
        expect(salePagePath("")).toBeNull();
        expect(salePagePath(null)).toBeNull();
    });
});
