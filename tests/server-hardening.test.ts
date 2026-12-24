import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PHOTO_BYTES, encodeEvent, isContractError } from "@/lib/contracts";
import { MAX_JSON_BODY_BYTES, readBodyCapped, readJsonBody } from "@/lib/platform/http";
import * as cardRoute from "@/app/api/[species]/card/[id]/route";
import * as createRoute from "@/app/api/[species]/readings/route";
import * as photoRoute from "@/app/api/[species]/readings/[id]/photo/route";
import { ApiError, readApiError } from "@/components/api/errors";
import { createReading, putFeatures, uploadPhoto } from "@/components/api/client";
import { forgetReading, rememberReading } from "@/components/api/local";
import { streamReading } from "@/components/api/stream";
import { catInput, createOk, fakeJpeg, installRuntime, resetRuntime } from "./helpers/api";

/** 没有 Content-Length 的请求体（分块传输），一共 total 字节 */
function chunkedBody(total: number, chunk = 16 * 1024): ReadableStream<Uint8Array> {
  let sent = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= total) return controller.close();
      const n = Math.min(chunk, total - sent);
      sent += n;
      controller.enqueue(new Uint8Array(n).fill(0x20));
    },
  });
}

const post = (path: string, body: BodyInit | null, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${path}`, { method: "POST", body, headers, ...(body instanceof ReadableStream ? { duplex: "half" } : {}) } as RequestInit);

describe("请求体上限（服务端边界）", () => {
  it("readBodyCapped：声明长度超限直接拒绝；分块传输读到上限就停", async () => {
    const declared = post("/x", "a".repeat(100), { "content-length": "100" });
    expect(await readBodyCapped(declared, 50)).toEqual({ ok: false, reason: "too_large" });

    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(1024));
      },
    });
    const res = await readBodyCapped(post("/x", endless), 8 * 1024);
    expect(res).toEqual({ ok: false, reason: "too_large" });
    expect(pulled, "超限后不再继续往下读").toBeLessThan(30);

    const ok = await readBodyCapped(post("/x", chunkedBody(1000)), 1000);
    expect(ok.ok && ok.bytes.byteLength).toBe(1000);
  });

  it("readJsonBody：合法 JSON、不合法与空体返回 undefined，超限抛 invalid_input", async () => {
    expect(await readJsonBody(post("/x", JSON.stringify({ a: 1 })))).toEqual({ a: 1 });
    expect(await readJsonBody(post("/x", "{坏"))).toBeUndefined();
    expect(await readJsonBody(new Request("http://localhost/x", { method: "POST" }))).toBeUndefined();
    await expect(readJsonBody(post("/x", chunkedBody(MAX_JSON_BODY_BYTES + 1)))).rejects.toSatisfy(
      (e) => isContractError(e) && e.code === "invalid_input" && e.message === "请求内容太大了",
    );
  });

  describe("路由", () => {
    beforeEach(() => {
      installRuntime();
    });
    afterEach(() => {
      resetRuntime();
    });

    it("创建：过大的 JSON 是 400 invalid_input，正常请求不受影响", async () => {
      const big = await createRoute.POST(post("/api/cat/readings", chunkedBody(MAX_JSON_BODY_BYTES + 1), { "content-type": "application/json" }), {
        params: Promise.resolve({ species: "cat" }),
      });
      expect(big.status).toBe(400);
      const body = await big.json();
      expect(body.error).toEqual({ code: "invalid_input", message: "请求内容太大了" });
      expect(await createOk("cat", catInput())).toHaveProperty("id");
    });

    it("照片：分块传输（没有 Content-Length）的超大请求读到上限就回 413", async () => {
      const { id } = await createOk("cat", catInput());
      const res = await photoRoute.POST(
        post(`/api/cat/readings/${id}/photo`, chunkedBody(MAX_PHOTO_BYTES + 256 * 1024), { "content-type": "multipart/form-data; boundary=x" }),
        { params: Promise.resolve({ species: "cat", id }) },
      );
      expect(res.status).toBe(413);
      expect((await res.json()).error.code).toBe("photo_too_large");
    });

    it("照片：不是表单的请求体回 400，中文提示", async () => {
      const { id } = await createOk("cat", catInput());
      const res = await photoRoute.POST(post(`/api/cat/readings/${id}/photo`, "not a form", { "content-type": "text/plain" }), {
        params: Promise.resolve({ species: "cat", id }),
      });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toEqual({ code: "invalid_input", message: "请求内容不是合法的表单" });
    });

    it("照片：正常的小图仍然通过", async () => {
      const { id, deleteToken } = await createOk("cat", catInput());
      const form = new FormData();
      form.set("photo", new File([fakeJpeg() as BlobPart], "p.jpg", { type: "image/jpeg" }));
      const res = await photoRoute.POST(new Request(`http://localhost/api/cat/readings/${id}/photo`, { method: "POST", headers: { "x-delete-token": deleteToken }, body: form }), {
        params: Promise.resolve({ species: "cat", id }),
      });
      expect(res.status).toBe(200);
    });

    it("分享卡：取数出意外时回中文纯文本 500，不漏出默认错误页", async () => {
      const rt = installRuntime();
      rt.rt.orchestrator.getRecord = () => {
        throw new Error("库忙");
      };
      const res = await cardRoute.GET(new Request("http://localhost/api/cat/card/abcdefghijklmnop.png") as never, {
        params: Promise.resolve({ species: "cat", id: "abcdefghijklmnop.png" }),
      });
      expect(res.status).toBe(500);
      expect(res.headers.get("content-type")).toContain("text/plain");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.text()).toBe("服务出了点问题，请稍后再试。");
      expect(rt.logs.some((l) => l.includes("error.report") && l.includes("库忙"))).toBe(true);
    });
  });
});

describe("客户端接口层", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    vi.useRealTimers();
  });

  /** 永不回应、只在被取消时报错的 fetch */
  const hangingFetch = () =>
    vi.fn((_input: unknown, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      });
    });

  const input = catInput() as never;

  it("响应头 30 秒没到：报「请求超时」，不是「网络不通」", async () => {
    vi.useFakeTimers();
    globalThis.fetch = hangingFetch() as never;
    const pending = createReading(input).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(29_000);
    let settled = false;
    void pending.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1_500);
    const err = await pending;
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code: "timeout", message: "请求超时了，请检查网络后再试。", status: 0 });
  });

  it("调用方取消照旧是取消（不被当成超时），响应头一到计时就停", async () => {
    const ctl = new AbortController();
    globalThis.fetch = hangingFetch() as never;
    const pending = createReading(input, ctl.signal).catch((e: unknown) => e);
    ctl.abort();
    expect(await pending).toMatchObject({ code: "network" });

    vi.useFakeTimers();
    globalThis.fetch = vi.fn(async () => new Response(JSON.stringify({ id: "x" }), { status: 200 })) as never;
    await expect(createReading(input)).resolves.toEqual({ id: "x" });
    expect(vi.getTimerCount(), "响应头到了，超时计时器不再挂着").toBe(0);
  });

  it("照片识别要等模型，不设客户端超时", async () => {
    vi.useFakeTimers();
    let release!: () => void;
    globalThis.fetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          release = () => resolve(new Response(JSON.stringify({ status: "ok" }), { status: 200 }));
        }),
    ) as never;
    const pending = uploadPhoto("cat", "abcdefghijklmnopqrstu", new Blob(["x"]));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    release();
    await expect(pending).resolves.toEqual({ status: "ok" });
  });

  it("改草稿的三个请求都带上本机记着的删除凭证；没有凭证（访客、换了设备）就不带这个头", async () => {
    const sent: Record<string, string>[] = [];
    globalThis.fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      sent.push(Object.fromEntries(new Headers(init?.headers)));
      return new Response("{}", { status: 200 });
    }) as never;
    const all = async (id: string) => {
      await uploadPhoto("cat", id, new Blob(["x"]));
      await putFeatures("cat", id, []);
      for await (const e of streamReading("cat", id)) void e;
    };
    const mine = "mineAAAAAAAAAAAAAAAAA";
    // 这里没有 localStorage（和隐私模式一样）：刚起盘的凭证留在内存里
    rememberReading({ id: mine, species: "cat", name: "雪团", deleteToken: "tok-1234567890abcdef" });
    await all(mine).catch(() => {}); // 假响应不是合法的事件流，这里只看请求头
    expect(sent.map((x) => x["x-delete-token"])).toEqual(Array(3).fill("tok-1234567890abcdef"));
    expect(sent[1]["content-type"]).toBe("application/json");

    sent.length = 0;
    await all("someoneElseAAAAAAAAAA").catch(() => {});
    expect(sent.map((x) => x["x-delete-token"])).toEqual([undefined, undefined, undefined]);
    forgetReading(mine);
  });

  it("非 JSON 的 413、429 也给能看懂的中文", async () => {
    expect(await readApiError(new Response("<html>", { status: 413 }))).toMatchObject({ message: "内容太大了，请压缩后再试。", status: 413 });
    expect(await readApiError(new Response("<html>", { status: 429 }))).toMatchObject({ message: "请求有点频繁，请稍后再试。" });
    expect((await readApiError(new Response("<html>", { status: 502 }))).message).toBe("服务暂时不可用，请稍后再试。");
  });

  /** 一个只发 lore 事件、之后一直挂着的响应体，记录有没有被取消 */
  function openStream(firstLines: string) {
    const state = { cancelled: false };
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(enc.encode(firstLines));
      },
      cancel() {
        state.cancelled = true;
      },
    });
    globalThis.fetch = vi.fn(async () => new Response(body, { status: 200 })) as never;
    return state;
  }
  const loreLine = encodeEvent({ type: "lore", data: { schemaVersion: 1, species: "cat", hits: [] } });

  it("解读流：调用方不再迭代时关掉响应体，服务端才能收到断开", async () => {
    const state = openStream(loreLine);
    const gen = streamReading("cat", "abcdefghijklmnopqrstu");
    expect((await gen.next()).value).toMatchObject({ type: "lore" });
    await gen.return(undefined);
    await vi.waitFor(() => expect(state.cancelled).toBe(true));
  });

  it("解读流：事件校验失败时报「解读中断」，同样关掉响应体", async () => {
    const state = openStream(loreLine + "这一行不是 JSON\n");
    const run = async () => {
      for await (const e of streamReading("cat", "abcdefghijklmnopqrstu")) void e;
    };
    await expect(run()).rejects.toMatchObject({ code: "stream_interrupted" });
    await vi.waitFor(() => expect(state.cancelled).toBe(true));
  });
});
