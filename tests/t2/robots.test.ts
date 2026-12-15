import { describe, expect, it } from "vitest";
import robots from "@/app/robots";

type Rule = { userAgent?: string | string[]; allow?: string | string[]; disallow?: string | string[] };
const asList = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/** 按 RFC 9309 判断某路径能不能抓：匹配最长的规则，同长度 Allow 优先；`*` 通配、`$` 结尾 */
function canCrawl(path: string, rule: Rule): boolean {
  const toRe = (p: string) => new RegExp("^" + p.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\$$/, "$"));
  const hits = [
    ...asList(rule.allow).map((p) => ({ p, allow: true })),
    ...asList(rule.disallow).map((p) => ({ p, allow: false })),
  ].filter((r) => toRe(r.p).test(path));
  if (hits.length === 0) return true;
  hits.sort((a, b) => b.p.length - a.p.length || Number(b.allow) - Number(a.allow));
  return hits[0].allow;
}

describe("robots.txt", () => {
  const out = robots();
  const rule = (Array.isArray(out.rules) ? out.rules[0] : out.rules) as Rule;

  it("一组规则，对所有爬虫；允许 /，禁止 /api/", () => {
    expect(Array.isArray(out.rules) ? out.rules : [out.rules]).toHaveLength(1);
    expect(rule.userAgent).toBe("*");
    expect(asList(rule.allow)).toContain("/");
    expect(asList(rule.disallow)).toEqual(["/api/"]);
  });

  it("不写 sitemap 与 host（它们要带域名，不在这里定）", () => {
    expect(out.sitemap).toBeUndefined();
    expect(out.host).toBeUndefined();
  });

  it("按最长匹配：页面能抓，接口不能抓", () => {
    for (const ok of ["/", "/pets", "/pets/lore", "/pets/lore/x1", "/pets/about", "/pets/legal"]) expect(canCrawl(ok, rule), ok).toBe(true);
    for (const no of ["/api/pets/readings", "/api/pets/readings/abc", "/api/pets/readings/abc/photo", "/api/pets/readings/abc/reading"]) expect(canCrawl(no, rule), no).toBe(false);
  });

  it("结果页不在 robots 里禁：它靠 noindex 保证不进索引，爬虫得抓得到页面才读得到这个标记，预览爬虫也才拿得到 og 标签", () => {
    expect(canCrawl("/pets/r/abcdefghijklmnop", rule)).toBe(true);
    expect(asList(rule.disallow).some((p) => p.includes("/r/"))).toBe(false);
  });

  it("分享卡图（普通版与 og 版）放行：预览爬虫要取 og:image", () => {
    for (const ok of ["/api/pets/card/abcdefghijklmnop.png", "/api/pets/card/abcdefghijklmnop.og.png"]) expect(canCrawl(ok, rule), ok).toBe(true);
  });

  it("首页的 og:image（品牌图）放行：预览爬虫遵守 robots.txt，拦了就没有缩略图", () => {
    expect(canCrawl("/api/brand/og.png", rule)).toBe(true);
    expect(canCrawl("/api/brand/other", rule)).toBe(false);
  });
});
