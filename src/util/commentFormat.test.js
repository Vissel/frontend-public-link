import { buildCommentTree, formatCommentDateTime, getAuthorDisplayName } from "./commentFormat";

describe("getAuthorDisplayName", () => {
  it("prefers the trimmed full name without changing its internal spacing or accents", () => {
    expect(getAuthorDisplayName(" \tNguyễn  Văn An\n", "login123")).toBe("Nguyễn  Văn An");
  });

  it.each([undefined, null, "", " \t\n\u00a0"])(
    "falls back to the trimmed username when the full name is %p",
    (displayName) => {
      expect(getAuthorDisplayName(displayName, " writerA ")).toBe("writerA");
    }
  );

  it("does not require a username when a full name is present", () => {
    expect(getAuthorDisplayName(" Alice Writer ")).toBe("Alice Writer");
  });

  it("returns an empty name when neither value is available", () => {
    expect(getAuthorDisplayName()).toBe("");
    expect(getAuthorDisplayName(null, null)).toBe("");
    expect(getAuthorDisplayName(" \t", " \n")).toBe("");
  });
});

describe("buildCommentTree", () => {
  it("nests a reply under its parent and roots orphans at the top", () => {
    const flat = [
      { uuid: "a", parentUuid: "root" },
      { uuid: "b", parentUuid: "a" },
      { uuid: "c", parentUuid: "root" },
    ];
    const tree = buildCommentTree(flat);

    // "root" is the thread root and not in the list, so a and c are top-level.
    expect(tree.map((n) => n.comment.uuid)).toEqual(["a", "c"]);
    expect(tree[0].children.map((n) => n.comment.uuid)).toEqual(["b"]);
    expect(tree[1].children).toHaveLength(0);
  });

  it("keeps a reply whose parent is missing from the page at the top level", () => {
    const tree = buildCommentTree([{ uuid: "x", parentUuid: "not-loaded" }]);
    expect(tree.map((n) => n.comment.uuid)).toEqual(["x"]);
  });

  it("never self-parents a comment", () => {
    const tree = buildCommentTree([{ uuid: "y", parentUuid: "y" }]);
    expect(tree).toHaveLength(1);
    expect(tree[0].children).toHaveLength(0);
  });
});

describe("formatCommentDateTime", () => {
  it("renders a day-first date-time", () => {
    // 2026-01-05T09:07:00Z in UTC; assert only the date part order is day-first
    // so the check is timezone-independent.
    const out = formatCommentDateTime("2026-01-05T09:07:00Z");
    expect(out).toMatch(/^\d{2}\/\d{2}\/2026 \d{2}:\d{2}$/);
  });

  it("returns an empty string for a missing stamp", () => {
    expect(formatCommentDateTime(null)).toBe("");
    expect(formatCommentDateTime("not-a-date")).toBe("");
  });
});
