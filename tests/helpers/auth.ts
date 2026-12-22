import { createFakeSmsSender, type SmsMessage } from "@/lib/auth";
import * as sendCodeRoute from "@/app/api/auth/send-code/route";
import * as verifyRoute from "@/app/api/auth/verify/route";
import * as sessionRoute from "@/app/api/auth/session/route";
import * as signOutRoute from "@/app/api/auth/sign-out/route";
import * as deleteAccountRoute from "@/app/api/auth/delete-account/route";
import * as listRoute from "@/app/api/account/readings/route";
import * as deleteOwnedRoute from "@/app/api/account/readings/[species]/[id]/route";
import * as claimRoute from "@/app/api/account/claim/route";
import { installRuntime, type Harness } from "./api";
import type { RuntimeOverrides } from "@/lib/platform/runtime";

/** 账号接口的测试辅助：假短信的收件箱就在内存里，登录一步到位。 */
export const PHONE = "13800138000";
export const PHONE_E164 = "+8613800138000";

const url = (p: string) => `http://localhost${p}`;
const json = (method: string, p: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(url(p), { method, headers: { "content-type": "application/json", host: "localhost", ...headers }, body: JSON.stringify(body) });

/** 防刷闸全关：登录流程的测试会反复给同一个号码发码；防刷自己的测试在 sms-guard.test.ts 里按需打开。 */
export const NO_AUTH_LIMITS = {
  SMS_COOLDOWN_SEC: "0",
  SMS_PER_PHONE_DAILY: "0",
  SMS_PER_CLIENT_HOURLY: "0",
  SMS_PER_CLIENT_DAILY: "0",
  SMS_CLIENT_PHONES_DAILY: "0",
  SMS_DAILY_BUDGET: "0",
  AUTH_VERIFY_PER_CLIENT_HOURLY: "0",
};

export interface AuthHarness extends Harness {
  outbox: SmsMessage[];
  lastCode(): string;
  signIn(phone?: string): Promise<{ cookie: string; res: Response }>;
}

export function installAuthRuntime(overrides: RuntimeOverrides = {}): AuthHarness {
  const outbox: SmsMessage[] = [];
  const h = installRuntime({ sms: createFakeSmsSender({ echo: false, outbox }), ...overrides, env: { ...NO_AUTH_LIMITS, ...overrides.env } });
  const lastCode = () => {
    const m = outbox.at(-1);
    if (!m) throw new Error("还没有发出过验证码");
    return m.code;
  };
  return {
    ...h,
    outbox,
    lastCode,
    async signIn(phone = PHONE) {
      const sent = await authApi.sendCode(phone);
      if (sent.status !== 200) throw new Error(`发验证码失败：${sent.status} ${await sent.text()}`);
      const res = await authApi.verify(phone, lastCode());
      if (res.status !== 200) throw new Error(`登录失败：${res.status} ${await res.text()}`);
      return { cookie: cookieOf(res), res };
    },
  };
}

/** 把响应里的 Set-Cookie 转成请求头 Cookie。 */
export function cookieOf(res: Response): string {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .filter((c) => !c.endsWith("="))
    .join("; ");
}

const withCookie = (cookie: string | undefined, headers: Record<string, string> = {}) => ({ ...(cookie ? { cookie } : {}), ...headers });

export const authApi = {
  deleteAccount: (cookie: string | undefined, body: unknown = { confirm: true }, headers: Record<string, string> = {}) =>
    deleteAccountRoute.POST(json("POST", "/api/auth/delete-account", body, withCookie(cookie, headers))),
  readings: (cookie?: string) => listRoute.GET(new Request(url("/api/account/readings"), { headers: withCookie(cookie) })),
  claim: (cookie: string | undefined, items: unknown, headers: Record<string, string> = {}) =>
    claimRoute.POST(json("POST", "/api/account/claim", typeof items === "object" && items !== null && "items" in items ? items : { items }, withCookie(cookie, headers))),
  deleteOwned: (cookie: string | undefined, species: string, id: string, headers: Record<string, string> = {}) =>
    deleteOwnedRoute.DELETE(new Request(url(`/api/account/readings/${species}/${id}`), { method: "DELETE", headers: { host: "localhost", ...withCookie(cookie, headers) } }), {
      params: Promise.resolve({ species, id }),
    }),
  sendCode: (phone: string, headers: Record<string, string> = {}) => sendCodeRoute.POST(json("POST", "/api/auth/send-code", { phone }, headers)),
  verify: (phone: string, code: string, headers: Record<string, string> = {}) => verifyRoute.POST(json("POST", "/api/auth/verify", { phone, code }, headers)),
  session: (cookie?: string) => sessionRoute.GET(new Request(url("/api/auth/session"), { headers: cookie ? { cookie } : {} })),
  signOut: (cookie?: string, headers: Record<string, string> = {}) =>
    signOutRoute.POST(json("POST", "/api/auth/sign-out", {}, { ...(cookie ? { cookie } : {}), ...headers })),
};
