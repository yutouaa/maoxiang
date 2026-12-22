import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AccountPage, { metadata } from "@/app/account/page";
import { summarizeClaim } from "@/components/account/MyReadings";
import { digitsOnly, formatLocalDate, isClaimable } from "@/components/account/format";
import { listSpecies } from "@/lib/species";

describe("账号页：展示用的小函数", () => {
  it("formatLocalDate 按本机时区取日期，认不出的原样返回", () => {
    // 测试进程固定 TZ=UTC（tests/setup/force-utc.ts）
    expect(formatLocalDate("2026-12-07T03:00:00.000Z")).toBe("2026 年 12 月 7 日");
    expect(formatLocalDate("not a date")).toBe("not a date");
  });

  it("digitsOnly：粘贴「验证码：123 456」也只留数字并截到位数", () => {
    expect(digitsOnly("验证码：123 456", 6)).toBe("123456");
    expect(digitsOnly("12345678", 6)).toBe("123456");
    expect(digitsOnly("abc", 6)).toBe("");
  });

  it("isClaimable：形状与服务端校验一致，坏数据不会拖垮整批认领", () => {
    const ok = { id: "a".repeat(21), species: "pets", deleteToken: "t".repeat(24) };
    expect(isClaimable(ok)).toBe(true);
    expect(isClaimable({ ...ok, id: "short" })).toBe(false);
    expect(isClaimable({ ...ok, id: "a/b".padEnd(21, "c") })).toBe(false);
    expect(isClaimable({ ...ok, species: "Cat" })).toBe(false);
    expect(isClaimable({ ...ok, species: 3 })).toBe(false);
    expect(isClaimable({ ...ok, deleteToken: "x" })).toBe(false);
    expect(isClaimable({ ...ok, deleteToken: "x".repeat(65) })).toBe(false);
    expect(isClaimable({ ...ok, deleteToken: undefined })).toBe(false);
  });

  it("summarizeClaim：收入、别人名下、已过期各说一句，全是空也有话说", () => {
    const r = (outcome: "claimed" | "already" | "taken" | "gone") => ({ id: "x", outcome });
    expect(summarizeClaim([r("claimed"), r("already")])).toBe("已把 2 条结果收进账号。");
    expect(summarizeClaim([r("claimed"), r("taken"), r("gone"), r("gone")])).toBe(
      "已把 1 条结果收进账号；1 条已经在别的账号名下，没能收入；2 条已过期或已删除，本机不再记着。",
    );
    expect(summarizeClaim([])).toBe("没有可收的结果。");
  });
});

describe("账号页（/account）", () => {
  const html = renderToStaticMarkup(<AccountPage />);

  it("服务端先画骨架：标题、说明、取状态中的加载提示；登录表单要等问过服务端才出现", () => {
    expect(html).toContain("<h1");
    expect(html).toContain("账号");
    expect(html).toContain("正在确认登录状态");
    expect(html).not.toContain("获取验证码");
  });

  it("不进搜索，且有页头的「账号」入口指向它", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(html).toContain('href="/account"');
  });

  it("页面代码里不写物种名：入口文字与物种名都来自各物种自己的文案", () => {
    // 渲染出的骨架里没有物种名；有入口的是客户端取到状态之后的画面（走 e2e）
    expect(html).not.toMatch(/猫|狗/);
  });
});

describe("路由占位", () => {
  it("没有物种的 id 与站点级路由同名（同名的物种页会被站点级路由盖住，永远打不开）", () => {
    const appDir = path.join(process.cwd(), "app");
    const reserved = readdirSync(appDir).filter((n) => statSync(path.join(appDir, n)).isDirectory() && !/^[[(_@]/.test(n));
    expect(reserved).toContain("account");
    expect(reserved).toContain("api");
    const ids = listSpecies().map((p) => p.id);
    for (const id of ids) expect(reserved, `物种 id「${id}」与 app/${id} 同名`).not.toContain(id);
  });
});
