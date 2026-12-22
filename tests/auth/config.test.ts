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

  it("防刷各道闸：缺省值、可改、0 为不限、非法值报变量名", () => {
    expect(loadAuthConfig({}).limits).toEqual({
      cooldownSec: 60,
      perPhoneDaily: 8,
      perClientHourly: 10,
      perClientDaily: 30,
      clientPhonesDaily: 5,
      dailyBudget: 2000,
      verifyPerClientHourly: 60,
    });
    expect(loadAuthConfig({ SMS_COOLDOWN_SEC: "0", SMS_DAILY_BUDGET: "500" }).limits).toMatchObject({ cooldownSec: 0, dailyBudget: 500 });
    expect(() => loadAuthConfig({ SMS_DAILY_BUDGET: "-1", SMS_COOLDOWN_SEC: "abc" })).toThrow(/SMS_DAILY_BUDGET[\s\S]*SMS_COOLDOWN_SEC|SMS_COOLDOWN_SEC[\s\S]*SMS_DAILY_BUDGET/);
  });

  it("AUTH_METHODS 留空或写 none 就是关闭", () => {
    expect(loadAuthConfig({ AUTH_METHODS: "" }).methods).toEqual([]);
    expect(loadAuthConfig({ AUTH_METHODS: "none" }).methods).toEqual([]);
    expect(loadAuthConfig({ AUTH_METHODS: "phone, phone" }).methods).toEqual(["phone"]);
    expect(loadAuthConfig({}).requireLogin).toBe(true);
    expect(loadAuthConfig({ AUTH_REQUIRE_LOGIN: "0" }).requireLogin).toBe(false);
    expect(() => loadAuthConfig({ AUTH_REQUIRE_LOGIN: "no" })).toThrow(/AUTH_REQUIRE_LOGIN/);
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
    const env = { SITE_URL: "https://maoxiang.example/some/path?x=1", AUTH_SECRET: "s".repeat(32) };
    expect(loadAuthConfig(env).siteUrl).toBe("https://maoxiang.example");
  });

  it("SITE_URL 是 https 时必须显式给 AUTH_SECRET；http 或账号功能关闭时不要求", () => {
    expect(() => loadAuthConfig({ SITE_URL: "https://maoxiang.example" })).toThrow(/AUTH_SECRET/);
    expect(loadAuthConfig({ SITE_URL: "http://localhost:3000" }).secret).toBeNull();
    expect(loadAuthConfig({ SITE_URL: "https://maoxiang.example", AUTH_METHODS: "none" }).secret).toBeNull();
  });
});
