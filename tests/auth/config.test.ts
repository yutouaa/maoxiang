import { describe, expect, it } from "vitest";
import { AuthConfigError, loadAuthConfig } from "@/lib/auth";

describe("账号配置", () => {
  it("什么都不设：手机号登录开启、假短信、30 天会话", () => {
    const c = loadAuthConfig({});
    expect(c.methods).toEqual(["phone"]);
    expect(c.secret).toBeNull();
    expect(c.sessionDays).toBe(30);
    expect(c.sms.provider).toBe("fake");
  });

  it("AUTH_METHODS 留空或写 none 就是关闭", () => {
    expect(loadAuthConfig({ AUTH_METHODS: "" }).methods).toEqual([]);
    expect(loadAuthConfig({ AUTH_METHODS: "none" }).methods).toEqual([]);
    expect(loadAuthConfig({ AUTH_METHODS: "phone, phone" }).methods).toEqual(["phone"]);
  });

  it("假短信回显：非 production 默认开，production 默认关，显式设置优先", () => {
    expect(loadAuthConfig({ NODE_ENV: "development" }).sms.fakeEcho).toBe(true);
    expect(loadAuthConfig({ NODE_ENV: "production" }).sms.fakeEcho).toBe(false);
    expect(loadAuthConfig({ NODE_ENV: "production", SMS_FAKE_ECHO: "1" }).sms.fakeEcho).toBe(true);
    expect(loadAuthConfig({ NODE_ENV: "development", SMS_FAKE_ECHO: "0" }).sms.fakeEcho).toBe(false);
  });

  it("不合法的值一起报出来，只写变量名、不回显值", () => {
    const secret = "short-secret-value";
    try {
      loadAuthConfig({ AUTH_METHODS: "wechat", AUTH_SECRET: secret, AUTH_SESSION_DAYS: "0", SMS_PROVIDER: "aliyun", SMS_FAKE_ECHO: "yes", SITE_URL: "ftp://x" });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(AuthConfigError);
      const msg = (e as Error).message;
      for (const name of ["AUTH_METHODS", "AUTH_SECRET", "AUTH_SESSION_DAYS", "SMS_PROVIDER", "SMS_FAKE_ECHO", "SITE_URL"]) expect(msg).toContain(name);
      expect(msg).not.toContain(secret);
    }
  });

  it("SITE_URL 只留 origin", () => {
    expect(loadAuthConfig({ SITE_URL: "https://maoxiang.example/some/path?x=1" }).siteUrl).toBe("https://maoxiang.example");
  });
});
