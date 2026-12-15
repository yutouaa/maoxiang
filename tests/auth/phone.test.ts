import { describe, expect, it } from "vitest";
import { maskPhone, normalizePhone } from "@/lib/auth";

describe("手机号规范化与打码", () => {
  it("接受 11 位大陆手机号，也接受 +86、86 前缀与空格短横线", () => {
    for (const raw of ["13800138000", "+8613800138000", "8613800138000", "138 0013 8000", "138-0013-8000", " +86 138 0013 8000 "]) {
      expect(normalizePhone(raw)).toBe("+8613800138000");
    }
  });

  it("拒绝不是大陆手机号的东西", () => {
    for (const raw of ["", "1380013800", "138001380000", "12800138000", "23800138000", "+4413800138000", "abc", "138001380a0", "+86+8613800138000"]) {
      expect(normalizePhone(raw), raw).toBeNull();
    }
    expect(normalizePhone("1".repeat(40))).toBeNull();
    expect(normalizePhone(13800138000 as unknown as string)).toBeNull();
  });

  it("展示只给打码形态", () => {
    expect(maskPhone("+8613800138000")).toBe("138****8000");
    expect(maskPhone("13800138000")).toBe("138****8000");
    expect(maskPhone("")).toBe("***");
    expect(maskPhone("garbage")).toBe("***");
  });
});
