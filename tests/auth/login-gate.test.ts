import { afterEach, describe, expect, it } from "vitest";
import type { ReadingListResponse } from "@/lib/auth";
import { api, catInput, events, fakeJpeg, installRuntime, resetRuntime } from "../helpers/api";
import { authApi, installAuthRuntime } from "../helpers/auth";

afterEach(() => resetRuntime());

const gated = (env: Record<string, string> = {}) => installAuthRuntime({ env: { AUTH_REQUIRE_LOGIN: "1", ...env } });
const errorCode = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;
const signedHeaders = (cookie: string) => ({ cookie, host: "localhost" });

describe("起盘、照片识别、生成解读要先登录", () => {
  it("缺省就要求登录", () => {
    // installRuntime 为别的测试把闸关了；这里传空串还原缺省
    expect(installAuthRuntime({ env: { AUTH_REQUIRE_LOGIN: "" } }).rt.loginRequired).toBe(true);
  });

  it("没登录：三个动作都是 401，什么也不建；登录后照常，结果归到名下", async () => {
    const h = gated();
    const anon = await api.create("cat", catInput());
    expect(anon.status).toBe(401);
    expect(await errorCode(anon)).toBe("unauthorized");

    const { cookie } = await h.signIn();
    const created = (await (await api.create("cat", catInput(), signedHeaders(cookie))).json()) as { id: string };
    const list = (await (await authApi.readings(cookie)).json()) as ReadingListResponse;
    expect(list.items.map((i) => i.id)).toEqual([created.id]);

    const photo = await api.photo("cat", created.id, fakeJpeg());
    expect(photo.status).toBe(401);
    expect((await api.photo("cat", created.id, fakeJpeg(), "image/jpeg", signedHeaders(cookie))).status).toBe(200);

    expect((await api.reading("cat", created.id)).status).toBe(401);
    const reading = await api.reading("cat", created.id, undefined, signedHeaders(cookie));
    expect(reading.status).toBe(200);
    expect((await events(reading)).at(-1)?.type).toBe("done");

    // 分享出去的链接不用登录就能看
    expect((await api.get("cat", created.id)).status).toBe(200);
  });

  it("假短信没有任何回显时，获取验证码直接报失败，不假装发出去了", async () => {
    const h = installRuntime({ env: { AUTH_REQUIRE_LOGIN: "1" } });
    const res = await authApi.sendCode("13800138000");
    expect(res.status).toBe(502);
    expect(await errorCode(res)).toBe("sms_failed");
    expect(h.logs.join("\n")).toContain("SMS_FAKE_ECHO=1");
  });

  it("别的网站带着你的 cookie 发来的请求一律拒绝", async () => {
    const h = gated();
    const { cookie } = await h.signIn();
    const res = await api.create("cat", catInput(), { ...signedHeaders(cookie), origin: "https://evil.example" });
    expect(res.status).toBe(403);
  });

  it("账号功能关闭，或设了 AUTH_REQUIRE_LOGIN=0：不拦", async () => {
    gated({ AUTH_METHODS: "none" });
    expect((await api.create("cat", catInput())).status).toBe(200);
    resetRuntime();

    installAuthRuntime({ env: { AUTH_REQUIRE_LOGIN: "0" } });
    expect((await api.create("cat", catInput())).status).toBe(200);
  });
});
