import { describe, expect, it } from "vitest";
import { turnBetween } from "@/components/ui/page-turn";

describe("点链接时往哪边翻", () => {
  it.each([
    ["/", "/x"],
    ["/x", "/x/lore"],
    ["/x/lore", "/x/lore/a-1"],
    ["/x/lore/a-1", "/x/lore/a-2"],
    ["/x", "/x/r/abc"],
    ["/x/lore", "/x/about"],
    ["/account", "/x"],
    ["/", "/account"],
  ])("%s → %s 往后展", (from, to) => expect(turnBetween(from, to)).toBe("next"));

  it.each([
    ["/x", "/"],
    ["/account", "/"],
    ["/x/lore/a-1", "/x/lore"],
    ["/x/lore/a-1", "/x"],
    ["/x/r/abc", "/x"],
  ])("%s → %s 回到上级，往前收", (from, to) => expect(turnBetween(from, to)).toBe("back"));

  it("只比整段路径：/x 不是 /xy 的上级", () => {
    expect(turnBetween("/xy/lore", "/x")).toBe("next");
  });
});
