import {
  createReadingResponseSchema,
  fixedClock,
  readEventStream,
  type Clock,
  type CreateReadingResponse,
  type StreamEvent,
} from "@/lib/contracts";
import { createLogger } from "@/lib/platform/log";
import { createRuntime, resetRuntime, setRuntime, type Runtime, type RuntimeOverrides } from "@/lib/platform/runtime";
import * as createRoute from "@/app/api/[species]/readings/route";
import * as recordRoute from "@/app/api/[species]/readings/[id]/route";
import * as photoRoute from "@/app/api/[species]/readings/[id]/photo/route";
import * as featuresRoute from "@/app/api/[species]/readings/[id]/features/route";
import * as readingRoute from "@/app/api/[species]/readings/[id]/reading/route";

/** 直接调路由处理函数的测试辅助：不起 HTTP 服务，走与线上相同的代码。 */
export const NOW_ISO = "2026-12-10T04:00:00Z";

export interface Harness {
  rt: Runtime;
  logs: string[];
  clock: { now(): Date; set(iso: string): void };
}

export function installRuntime(overrides: RuntimeOverrides = {}): Harness {
  const logs: string[] = [];
  let current = fixedClock(NOW_ISO);
  const clock: Harness["clock"] = {
    now: () => current.now(),
    set: (iso) => {
      current = fixedClock(iso);
    },
  };
  const { env, ...rest } = overrides;
  const rt = createRuntime({
    // 测试用内存库；限流与预算默认关闭、起盘不要求登录（专门的测试再打开）
    env: { AUTH_REQUIRE_LOGIN: "0", MODEL_MODE: "mock", DATABASE_PATH: ":memory:", SMS_FAKE_ECHO: "0", RATE_DAILY_CREATE: "0", RATE_DAILY_PHOTO: "0", RATE_DAILY_READING: "0", RATE_DAILY_EDIT: "0", DAILY_TOKEN_BUDGET: "0", ...env },
    clock: clock as Clock,
    housekeeping: false,
    log: createLogger({ sink: (l) => logs.push(l), level: "debug" }),
    ...rest,
  });
  setRuntime(rt);
  return { rt, logs, clock };
}
export { resetRuntime };

const url = (p: string) => `http://localhost${p}`;
const ctx = <T extends Record<string, string>>(params: T) => ({ params: Promise.resolve(params) });

export const catInput = (over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  species: "cat",
  name: "雪团",
  sex: "female",
  birth: { mode: "exact", year: 2021, month: 6, day: 15 },
  ...over,
});
export const dogInput = (over: Record<string, unknown> = {}) => catInput({ species: "fixture-dog", name: "旺财", ...over });

/**
 * 起盘时拿到的删除凭证，编号 → 凭证。改草稿的请求默认带上它，和起盘的那台设备一样；
 * 要扮别人，就在请求头里显式写 x-delete-token（空串等于不带）。
 */
const tokens = new Map<string, string>();
const ownerHeaders = (id: string, headers: Record<string, string>) => {
  const own = tokens.get(id);
  return { ...(own ? { "x-delete-token": own } : {}), ...headers };
};
/** 不带凭证：点开别人链接的人 */
export const NO_TOKEN = { "x-delete-token": "" };

export const api = {
  create: async (species: string, body: unknown, headers: Record<string, string> = {}) => {
    const res = await createRoute.POST(
      new Request(url(`/api/${species}/readings`), {
        method: "POST",
        // 真实请求一定带 Host；同源检查拿它与 Origin 比
        headers: { "content-type": "application/json", host: "localhost", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
      ctx({ species }),
    );
    if (res.status === 200) {
      const { id, deleteToken } = (await res.clone().json()) as { id: string; deleteToken: string };
      tokens.set(id, deleteToken);
    }
    return res;
  },
  get: (species: string, id: string) => recordRoute.GET(new Request(url(`/api/${species}/readings/${id}`)), ctx({ species, id })),
  del: (species: string, id: string, token?: string) =>
    recordRoute.DELETE(
      new Request(url(`/api/${species}/readings/${id}`), { method: "DELETE", headers: token ? { "x-delete-token": token } : {} }),
      ctx({ species, id }),
    ),
  photo: (species: string, id: string, bytes: Uint8Array | null, mimeType = "image/jpeg", headers: Record<string, string> = {}) => {
    const form = new FormData();
    if (bytes) form.set("photo", new File([bytes as BlobPart], "p", { type: mimeType }));
    return photoRoute.POST(new Request(url(`/api/${species}/readings/${id}/photo`), { method: "POST", headers: ownerHeaders(id, headers), body: form }), ctx({ species, id }));
  },
  features: (species: string, id: string, body: unknown, headers: Record<string, string> = {}) =>
    featuresRoute.PUT(
      new Request(url(`/api/${species}/readings/${id}/features`), {
        method: "PUT",
        headers: { "content-type": "application/json", host: "localhost", ...ownerHeaders(id, headers) },
        body: JSON.stringify(body),
      }),
      ctx({ species, id }),
    ),
  reading: (species: string, id: string, signal?: AbortSignal, headers: Record<string, string> = {}) =>
    readingRoute.POST(new Request(url(`/api/${species}/readings/${id}/reading`), { method: "POST", signal, headers: ownerHeaders(id, headers) }), ctx({ species, id })),
};

export async function createOk(species: string, body: unknown): Promise<CreateReadingResponse> {
  const res = await api.create(species, body);
  if (res.status !== 200) throw new Error(`创建失败：${res.status} ${await res.text()}`);
  return createReadingResponseSchema.parse(await res.json());
}

export async function events(res: Response): Promise<StreamEvent[]> {
  if (!res.body) throw new Error("没有响应体");
  const out: StreamEvent[] = [];
  for await (const e of readEventStream(res.body)) out.push(e);
  return out;
}

/** 最小的「看起来像 JPEG」的字节串：魔数加填充，可附带 mock 看图的钩子文字。 */
export function fakeJpeg(extra = "", size = 256): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set([0xff, 0xd8, 0xff, 0xe0], 0);
  bytes.set(new TextEncoder().encode(extra), 4);
  return bytes;
}

/** 一张真实可解码的 8×8 JPEG：真实看图模块会先解码再编码（去元数据、限像素），假字节过不去。 */
export function realJpeg(): Uint8Array {
  return new Uint8Array(
    Buffer.from(
      "/9j/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKABiz//2Q==",
      "base64",
    ),
  );
}
