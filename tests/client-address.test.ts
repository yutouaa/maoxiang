import { describe, expect, it } from "vitest";
import { clientAddress, sourceOf, trustedProxyHops } from "@/lib/platform/client-address";
import { clientKey } from "@/lib/platform/http";

const h = (init: Record<string, string>) => new Headers(init);

describe("请求方地址（限流计数的依据）", () => {
  it("默认取最近一层代理追加的那一项（最右），客户端自己写在左边的内容不起作用", () => {
    expect(clientAddress(h({ "x-forwarded-for": "198.51.100.7" }), 1)).toBe("198.51.100.7");
    // 客户端伪造了最左一项，代理把真实对端追加在右边
    expect(clientAddress(h({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 203.0.113.9" }), 1)).toBe("203.0.113.9");
  });

  it("前面有 N 层代理就从右数第 N 项；链比跳数短时退回最左一项", () => {
    const xff = h({ "x-forwarded-for": "9.9.9.9, 203.0.113.9, 10.0.0.2" });
    expect(clientAddress(xff, 2)).toBe("203.0.113.9");
    expect(clientAddress(xff, 3)).toBe("9.9.9.9");
    expect(clientAddress(xff, 8)).toBe("9.9.9.9");
  });

  it("没有 X-Forwarded-For 时用 X-Real-IP；都没有返回 null", () => {
    expect(clientAddress(h({ "x-real-ip": " 203.0.113.5 " }), 1)).toBe("203.0.113.5");
    expect(clientAddress(h({}), 1)).toBeNull();
    // 空项、超长项当作没有
    expect(clientAddress(h({ "x-forwarded-for": " , ," }), 1)).toBeNull();
    expect(clientAddress(h({ "x-forwarded-for": `1.2.3.4, ${"a".repeat(200)}` }), 1)).toBe("1.2.3.4");
  });

  it("跳数为 0：不信任任何代理头", () => {
    expect(clientAddress(h({ "x-forwarded-for": "1.2.3.4", "x-real-ip": "5.6.7.8" }), 0)).toBeNull();
  });

  it("TRUSTED_PROXY_HOPS：缺省 1；非法值回到 1；0 到 10 的整数有效", () => {
    expect(trustedProxyHops({})).toBe(1);
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: "" })).toBe(1);
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: "0" })).toBe(0);
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: "2" })).toBe(2);
    for (const bad of ["-1", "1.5", "abc", "11", "NaN"]) expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: bad })).toBe(1);
  });
});

describe("归并成来源（sourceOf）", () => {
  it("IPv6 只看前 64 位：同一网段换尾号还是同一个来源，写法不同也一样", () => {
    const same = ["2001:db8:1:2::1", "2001:db8:1:2:ffff:ffff:ffff:ffff", "2001:0DB8:0001:0002:0:0:0:9", "[2001:db8:1:2::7]", "[2001:db8:1:2::7]:51234", "2001:db8:1:2::5%eth0"];
    expect(new Set(same.map(sourceOf))).toEqual(new Set(["2001:db8:1:2::/64"]));
    expect(sourceOf("2001:db8:1:3::1")).toBe("2001:db8:1:3::/64");
    expect(sourceOf("::1")).toBe("0:0:0:0::/64");
    expect(sourceOf("2001:db8::")).toBe("2001:db8:0:0::/64");
  });

  it("IPv4 按整个地址；套在 IPv6 里的写法、带端口的写法与直接写的是同一个来源", () => {
    for (const a of ["203.0.113.9", "203.0.113.9:4431", "::ffff:203.0.113.9", "::ffff:cb00:7109", "[::FFFF:203.0.113.9]:80"]) expect(sourceOf(a), a).toBe("203.0.113.9");
    expect(sourceOf("203.0.113.10")).not.toBe(sourceOf("203.0.113.9"));
  });

  it("认不出是地址的原样返回", () => {
    for (const a of ["unknown", "1.2.3", "2001:db8", "_hidden", "::ffff:999.1.1.1", ""]) expect(sourceOf(a)).toBe(a);
  });

  it("clientAddress 给的已经是归并后的来源", () => {
    expect(clientAddress(h({ "x-forwarded-for": "1.1.1.1, 2001:db8:1:2:aaaa::1" }), 1)).toBe("2001:db8:1:2::/64");
    expect(clientAddress(h({ "x-real-ip": "2001:db8:1:2:bbbb::1" }), 1)).toBe("2001:db8:1:2::/64");
  });
});

describe("clientKey", () => {
  const req = (xff?: string) => new Request("http://localhost/x", { headers: xff ? { "x-forwarded-for": xff } : {} });

  it("伪造最左一项换不出新的计数桶", () => {
    const real = "203.0.113.9";
    const keys = new Set([1, 2, 3, 4, 5].map((i) => clientKey(req(`10.0.0.${i}, ${real}`), "salt")));
    expect(keys.size).toBe(1);
    expect(clientKey(req(real), "salt")).toBe([...keys][0]);
  });

  it("不同地址、不同盐得到不同的标识；输出是 16 位十六进制，不含地址原文", () => {
    const a = clientKey(req("203.0.113.9"), "salt");
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(clientKey(req("203.0.113.10"), "salt")).not.toBe(a);
    expect(clientKey(req("203.0.113.9"), "other")).not.toBe(a);
    expect(a).not.toContain("203");
  });

  it("同一段 IPv6 里换着尾号来，落在同一个桶", () => {
    const keys = new Set(Array.from({ length: 30 }, (_, i) => clientKey(req(`2001:db8:1:2::${(i + 1).toString(16)}`), "salt")));
    expect(keys.size).toBe(1);
  });

  it("没有任何代理头时归到同一个桶", () => {
    expect(clientKey(req(), "salt")).toBe(clientKey(req(), "salt"));
  });
});
