import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResolvingMetadata } from "next";
import { metadata as rootMetadata } from "@/app/layout";
import { generateMetadata } from "@/app/page";

// generateMetadata 里读请求头：测试里换成可控的头
const state = vi.hoisted(() => ({ headers: {} as Record<string, string> }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(state.headers) }));

/** 按 Next 的解析规则手工还原「根布局解析后的元数据」：字符串标题变成 { absolute, template } */
function resolvedParent(): ResolvingMetadata {
  const og = rootMetadata.openGraph!;
  return Promise.resolve({
    title: { absolute: (rootMetadata.title as { default: string }).default, template: null },
    description: rootMetadata.description ?? null,
    openGraph: { ...og, title: { absolute: og.title as string, template: null } },
  }) as unknown as ResolvingMetadata;
}

beforeEach(() => {
  // 本机环境里可能配了 SITE_URL；除非用例自己指定，一律按请求头取
  vi.stubEnv("SITE_URL", "");
});

afterEach(() => {
  state.headers = {};
  vi.unstubAllEnvs();
});

describe("首页 generateMetadata：品牌分享图", () => {
  it("og:image 与 twitter:image 是绝对地址，按请求 Host 取 origin（与结果页同一套）", async () => {
    state.headers = { host: "maoxiang.test" };
    const m = await generateMetadata({}, resolvedParent());
    expect(m.openGraph?.images).toEqual([
      { url: "http://maoxiang.test/api/brand/og.png", width: 1200, height: 630, alt: expect.any(String) },
    ]);
    expect(m.twitter).toMatchObject({ card: "summary_large_image", images: ["http://maoxiang.test/api/brand/og.png"] });
  });

  it("SITE_URL 优先于 Host；反向代理的 X-Forwarded-* 也认", async () => {
    state.headers = { host: "ignored.test" };
    vi.stubEnv("SITE_URL", "https://site.example/ignored-path");
    expect((await generateMetadata({}, resolvedParent())).openGraph?.images).toMatchObject([{ url: "https://site.example/api/brand/og.png" }]);
    vi.stubEnv("SITE_URL", "");
    state.headers = { host: "internal:3000", "x-forwarded-host": "pet.example", "x-forwarded-proto": "https" };
    expect((await generateMetadata({}, resolvedParent())).openGraph?.images).toMatchObject([{ url: "https://pet.example/api/brand/og.png" }]);
  });

  it("openGraph 整块替换了根布局的，所以 title、description、siteName、locale 要原样带上；alt 是标题", async () => {
    state.headers = { host: "h.test" };
    const og = rootMetadata.openGraph!;
    const m = await generateMetadata({}, resolvedParent());
    expect(m.openGraph).toMatchObject({ type: "website", locale: og.locale, siteName: og.siteName, title: og.title, description: og.description });
    expect(og.locale).toBe("zh_CN");
    expect((m.openGraph?.images as { alt: string }[])[0].alt).toBe(og.title);
    expect(m.twitter).toMatchObject({ title: og.title, description: og.description });
  });

  it("不设文档 title：标题仍是根布局的 default，不会被 template 套两遍；也不 noindex", async () => {
    state.headers = { host: "h.test" };
    const m = await generateMetadata({}, resolvedParent());
    expect(m.title).toBeUndefined();
    expect(m.robots).toBeUndefined();
  });

  it("没有任何物种信息：整份 meta 里没有物种字面量", async () => {
    state.headers = { host: "h.test" };
    const json = JSON.stringify(await generateMetadata({}, resolvedParent()));
    expect(json).not.toMatch(/[猫狗]/);
    expect(json).not.toMatch(/(?<![A-Za-z])(?:cat|dog)(?![a-z])/i);
  });
});
