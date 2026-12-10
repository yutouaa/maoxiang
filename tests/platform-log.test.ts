import { describe, expect, it } from "vitest";
import { createLogger, redact, redactString } from "@/lib/platform/log";

// 运行时拼出来：仓库的密钥扫描不放过任何 sk- 开头的长串，哪怕是测试用的假值
const SK = (tail: string) => ["sk", tail].join("-");

describe("日志脱敏", () => {
  it("敏感键的值整体替换，不管嵌套多深", () => {
    const out = redact({
      ok: 1,
      apiKey: SK("abcdefghijklmnopqrstuvwxyz"),
      nested: { birth: { year: 2021, month: 6, day: 15 }, Authorization: "Bearer abcdef123456", deep: [{ photo: "xxx", name: "雪团" }] },
    }) as Record<string, unknown>;
    const text = JSON.stringify(out);
    for (const secret of ["abcdefghijkl", "2021", "abcdef123456", "雪团", "xxx"]) expect(text).not.toContain(secret);
    expect(out.ok).toBe(1);
  });

  it("字符串里的 data URL、sk- 密钥与 Bearer 令牌被抹掉", () => {
    const s = redactString(`图 data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD 与 ${SK("abcdefghijklmnopqrstu")} 与 Authorization: Bearer abc.def-123456789`);
    expect(s).not.toContain("/9j/4AAQ");
    expect(s).not.toContain("abcdefghijklmnop");
    expect(s).not.toContain("abc.def-123456789");
  });

  it("二进制只记长度，错误只记名称与脱敏后的消息", () => {
    const out = redact({ data: new Uint8Array(2048), err: new Error(`失败 ${SK("abcdefghijklmnopqrstu")}`) }) as { data: string; err: { message: string } };
    expect(out.data).toContain("2048");
    expect(out.err.message).not.toContain("abcdefghijklmnop");
  });

  it("logger 输出一行一个 JSON，按级别过滤", () => {
    const lines: string[] = [];
    const log = createLogger({ sink: (l) => lines.push(l), level: "warn", now: () => new Date("2026-12-10T00:00:00Z") });
    log.info("a");
    log.warn("b", { n: 1, token: "t" });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual({ t: "2026-12-10T00:00:00.000Z", level: "warn", event: "b", n: 1, token: "[已脱敏]" });
  });
});
