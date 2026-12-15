import { describe, expect, it } from "vitest";
import { isAuthError } from "@/lib/auth/errors";
import { assertSameOrigin } from "@/lib/platform/auth-http";

const req = (headers: Record<string, string>, url = "http://localhost/api/auth/send-code") => new Request(url, { method: "POST", headers });
const verdict = (r: Request, siteUrl: string | null = null) => {
  try {
    assertSameOrigin(r, siteUrl);
    return "ok";
  } catch (err) {
    return isAuthError(err) ? err.code : "other";
  }
};

describe("assertSameOrigin：Origin 的主机与站点自己的主机比", () => {
  it("没有 Origin：不是浏览器发的就放行，Sec-Fetch-Site 写着 cross-site 才拒", () => {
    expect(verdict(req({}))).toBe("ok");
    expect(verdict(req({ "sec-fetch-site": "same-origin" }))).toBe("ok");
    expect(verdict(req({ "sec-fetch-site": "cross-site" }))).toBe("forbidden");
  });

  it("Origin 与 Host 一致放行，不一致拒绝（端口也要一致）", () => {
    expect(verdict(req({ origin: "http://127.0.0.1:3100", host: "127.0.0.1:3100" }))).toBe("ok");
    expect(verdict(req({ origin: "http://evil.example", host: "127.0.0.1:3100" }))).toBe("forbidden");
    expect(verdict(req({ origin: "http://127.0.0.1:9999", host: "127.0.0.1:3100" }))).toBe("forbidden");
    // 大小写不敏感
    expect(verdict(req({ origin: "https://Site.Example", host: "site.example" }))).toBe("ok");
  });

  it("不看 Next 拼出的请求地址：服务端以 -H 127.0.0.1 起时请求地址是 localhost，浏览器访问的是 127.0.0.1", () => {
    expect(verdict(req({ origin: "http://127.0.0.1:3100", host: "127.0.0.1:3100" }, "http://localhost:3100/api/auth/send-code"))).toBe("ok");
    // 反过来：Origin 恰好等于请求地址，却和 Host 对不上，不放行
    expect(verdict(req({ origin: "http://localhost:3100", host: "127.0.0.1:3100" }, "http://localhost:3100/api/auth/send-code"))).toBe("forbidden");
  });

  it("配了 SITE_URL：站点地址的主机也认（代理把 Host 改成内部名时）；反向代理带的 X-Forwarded-Host 也认", () => {
    expect(verdict(req({ origin: "https://maoxiang.example", host: "internal:3000" }), "https://maoxiang.example")).toBe("ok");
    expect(verdict(req({ origin: "https://maoxiang.example", host: "internal:3000", "x-forwarded-host": "maoxiang.example" }))).toBe("ok");
    expect(verdict(req({ origin: "https://maoxiang.example", host: "internal:3000", "x-forwarded-host": "a.example, maoxiang.example" }))).toBe("forbidden");
    expect(verdict(req({ origin: "https://evil.example", host: "internal:3000" }), "https://maoxiang.example")).toBe("forbidden");
  });

  it("Origin 写成 null 或乱码：拒绝；有 Origin 却没有 Host、也没有 SITE_URL：拒绝（宁严勿松）", () => {
    expect(verdict(req({ origin: "null", host: "localhost" }))).toBe("forbidden");
    expect(verdict(req({ origin: "::::", host: "localhost" }))).toBe("forbidden");
    expect(verdict(req({ origin: "http://localhost" }))).toBe("forbidden");
  });
});
