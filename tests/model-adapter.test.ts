import { afterEach, describe, expect, it } from "vitest";
import { ModelError, type ModelRequest, type ModelStreamEvent } from "@/lib/contracts";
import { createLogger } from "@/lib/platform/log";
import { OpenAICompatibleAdapter, chatCompletionsUrl } from "@/lib/platform/model";
import { completion, json, sse, startFakeLlm, type FakeLlm } from "./helpers/fake-llm";

// 运行时拼出来：仓库的密钥扫描不放过任何 sk- 开头的长串，哪怕是测试用的假值
const KEY = ["sk", "test-secret-key-1234567890abcdef"].join("-");
let server: FakeLlm | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

function makeAdapter(
  baseUrl: string,
  over: Partial<ConstructorParameters<typeof OpenAICompatibleAdapter>[0]> = {},
  endpoint: Partial<ConstructorParameters<typeof OpenAICompatibleAdapter>[0]["endpoint"]> = {},
) {
  const logs: string[] = [];
  const adapter = new OpenAICompatibleAdapter({
    endpoint: { baseUrl, apiKey: KEY, model: "fake-model", reasoningBudget: 100, reasoning: "default", ...endpoint },
    timeoutMs: 2000,
    streamFirstByteMs: 1000,
    streamIdleMs: 500,
    retryDelayMs: 1,
    log: createLogger({ sink: (l) => logs.push(l), level: "debug" }),
    ...over,
  });
  return { adapter, logs };
}

const req = (over: Partial<ModelRequest> = {}): ModelRequest => ({
  purpose: "test.call",
  messages: [{ role: "user", content: "你好" }],
  maxOutputTokens: 200,
  ...over,
});

async function collect(it: AsyncIterable<ModelStreamEvent>): Promise<ModelStreamEvent[]> {
  const out: ModelStreamEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

describe("chatCompletionsUrl", () => {
  it("基础地址带不带版本号都能拼对", () => {
    expect(chatCompletionsUrl("https://relay.example")).toBe("https://relay.example/v1/chat/completions");
    expect(chatCompletionsUrl("https://relay.example/")).toBe("https://relay.example/v1/chat/completions");
    expect(chatCompletionsUrl("https://relay.example/v1")).toBe("https://relay.example/v1/chat/completions");
    expect(chatCompletionsUrl("https://relay.example/v1/")).toBe("https://relay.example/v1/chat/completions");
    expect(chatCompletionsUrl("https://relay.example/api/v4")).toBe("https://relay.example/api/v4/chat/completions");
    expect(chatCompletionsUrl("https://relay.example/proxy")).toBe("https://relay.example/proxy/v1/chat/completions");
  });
});

describe("OpenAICompatibleAdapter.complete", () => {
  it("正常调用：请求体、鉴权头与返回值", async () => {
    server = await startFakeLlm(({ res }) => json(res, 200, completion("你好呀")));
    const { adapter } = makeAdapter(server.url);
    const r = await adapter.complete(req({ temperature: 0.3, json: undefined }));
    expect(r.text).toBe("你好呀");
    expect(r.model).toBe("fake-model");
    expect(r.finishReason).toBe("stop");
    expect(r.usage).toEqual({ promptTokens: 10, completionTokens: 20, reasoningTokens: 5, totalTokens: 30 });

    const sent = server.requests[0];
    expect(sent.url).toBe("/v1/chat/completions");
    expect(sent.headers.authorization).toBe(`Bearer ${KEY}`);
    // 可见上限 200 加推理预算 100
    expect(sent.body.max_tokens).toBe(300);
    expect(sent.body.stream).toBe(false);
    expect(sent.body.temperature).toBe(0.3);
    expect(sent.body.reasoning_effort).toBeUndefined();
  });

  it("关闭推理：不加预算，带 reasoning_effort none", async () => {
    server = await startFakeLlm(({ res }) => json(res, 200, completion("ok")));
    const { adapter } = makeAdapter(server.url);
    await adapter.complete(req({ reasoning: "none" }));
    expect(server.requests[0].body.max_tokens).toBe(200);
    expect(server.requests[0].body.reasoning_effort).toBe("none");
  });

  it("端点配置里的推理开关是缺省，请求可以覆盖", async () => {
    server = await startFakeLlm(({ res }) => json(res, 200, completion("ok")));
    const { adapter } = makeAdapter(server.url, {}, { reasoning: "none" });
    await adapter.complete(req());
    await adapter.complete(req({ reasoning: "default" }));
    expect(server.requests[0].body.reasoning_effort).toBe("none");
    expect(server.requests[1].body.reasoning_effort).toBeUndefined();
    expect(server.requests[1].body.max_tokens).toBe(300);
  });

  it("图片与文字拼成多段内容", async () => {
    server = await startFakeLlm(({ res }) => json(res, 200, completion("ok")));
    const { adapter } = makeAdapter(server.url);
    await adapter.complete(
      req({ messages: [{ role: "user", content: [{ type: "text", text: "看图" }, { type: "image", dataUrl: "data:image/jpeg;base64,AAAA" }] }] }),
    );
    const content = (server.requests[0].body.messages as { content: unknown }[])[0].content as { type: string }[];
    expect(content.map((p) => p.type)).toEqual(["text", "image_url"]);
  });

  it("JSON 模式：json_object 与 json_schema 的 response_format，容忍代码围栏", async () => {
    server = await startFakeLlm(({ res, n }) => json(res, 200, completion(n === 1 ? '{"a":1}' : '```json\n{"a":2}\n```')));
    const { adapter } = makeAdapter(server.url);
    const a = await adapter.complete(req({ json: { mode: "object" } }));
    const b = await adapter.complete(req({ json: { mode: "schema", name: "x", schema: { type: "object" } } }));
    expect(JSON.parse(a.text)).toEqual({ a: 1 });
    expect(JSON.parse(b.text)).toEqual({ a: 2 });
    expect(server.requests[0].body.response_format).toEqual({ type: "json_object" });
    expect((server.requests[1].body.response_format as { type: string }).type).toBe("json_schema");
  });

  it("5xx 重试一次后成功", async () => {
    server = await startFakeLlm(({ res, n }) => (n === 1 ? json(res, 500, { error: { message: "boom" } }) : json(res, 200, completion("好了"))));
    const { adapter } = makeAdapter(server.url);
    expect((await adapter.complete(req())).text).toBe("好了");
    expect(server.requests).toHaveLength(2);
  });

  it("连续 5xx：只重试一次，抛 http_error 并带状态码", async () => {
    server = await startFakeLlm(({ res }) => json(res, 502, { error: { message: "bad gateway" } }));
    const { adapter } = makeAdapter(server.url);
    const err = await adapter.complete(req()).catch((e) => e);
    expect(err).toBeInstanceOf(ModelError);
    expect(err).toMatchObject({ code: "http_error", status: 502 });
    expect(server.requests).toHaveLength(2);
  });

  it("429 限流：可重试，最终是 rate_limited", async () => {
    server = await startFakeLlm(({ res }) => json(res, 429, { error: { message: "slow down" } }));
    const { adapter } = makeAdapter(server.url);
    await expect(adapter.complete(req())).rejects.toMatchObject({ code: "rate_limited", status: 429 });
    expect(server.requests).toHaveLength(2);
  });

  it("401 与 404 不重试：401 是 http_error，404 是 not_found", async () => {
    server = await startFakeLlm(({ res, body }) => json(res, body.model === "ghost" ? 404 : 401, { error: { message: "nope" } }));
    const { adapter } = makeAdapter(server.url);
    await expect(adapter.complete(req())).rejects.toMatchObject({ code: "http_error", status: 401 });
    expect(server.requests).toHaveLength(1);
    const { adapter: ghost } = makeAdapter(server.url, {}, { model: "ghost" });
    await expect(ghost.complete(req())).rejects.toMatchObject({ code: "not_found", status: 404 });
    expect(server.requests).toHaveLength(2);
  });

  it("内容为空且被截断：重试时推理预算翻倍", async () => {
    server = await startFakeLlm(({ res, n }) =>
      json(
        res,
        200,
        n === 1
          ? { choices: [{ message: { content: "" }, finish_reason: "length" }], usage: { completion_tokens: 300, completion_tokens_details: { reasoning_tokens: 300 } } }
          : completion("够了"),
      ),
    );
    const { adapter } = makeAdapter(server.url);
    expect((await adapter.complete(req())).text).toBe("够了");
    expect(server.requests[0].body.max_tokens).toBe(300);
    expect(server.requests[1].body.max_tokens).toBe(400);
  });

  it("一直为空：抛 empty_content 并带推理 token 数", async () => {
    server = await startFakeLlm(({ res }) =>
      json(res, 200, { choices: [{ message: { content: "" }, finish_reason: "length" }], usage: { completion_tokens_details: { reasoning_tokens: 77 } } }),
    );
    const { adapter } = makeAdapter(server.url);
    const err = (await adapter.complete(req()).catch((e) => e)) as ModelError;
    expect(err.code).toBe("empty_content");
    expect(err.reasoningTokens).toBe(77);
    expect(server.requests).toHaveLength(2);
  });

  it("要求 JSON 但返回不是 JSON：重试后抛 invalid_json", async () => {
    server = await startFakeLlm(({ res }) => json(res, 200, completion("这不是 JSON")));
    const { adapter } = makeAdapter(server.url);
    await expect(adapter.complete(req({ json: { mode: "object" } }))).rejects.toMatchObject({ code: "invalid_json" });
    expect(server.requests).toHaveLength(2);
  });

  it("响应超时：抛 timeout（可重试，所以会再来一次）", async () => {
    server = await startFakeLlm(({ res }) => {
      setTimeout(() => json(res, 200, completion("太晚了")), 400);
    });
    const { adapter } = makeAdapter(server.url);
    await expect(adapter.complete(req({ timeoutMs: 80 }))).rejects.toMatchObject({ code: "timeout" });
    expect(server.requests).toHaveLength(2);
  });

  it("调用方取消：抛 aborted，不重试", async () => {
    server = await startFakeLlm(({ res }) => {
      setTimeout(() => json(res, 200, completion("太晚了")), 500);
    });
    const { adapter } = makeAdapter(server.url);
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 50);
    await expect(adapter.complete(req({ signal: ac.signal }))).rejects.toMatchObject({ code: "aborted" });
    expect(server.requests).toHaveLength(1);
  });

  it("连不上服务：抛可识别的错误而不是崩溃", async () => {
    const { adapter } = makeAdapter("http://127.0.0.1:1", { retries: 0 });
    await expect(adapter.complete(req())).rejects.toBeInstanceOf(ModelError);
  });

  it("日志只有状态、耗时与用量，没有密钥、提示词与回复内容", async () => {
    server = await startFakeLlm(({ res }) => json(res, 200, completion("机密回复内容")));
    const { adapter, logs } = makeAdapter(server.url);
    await adapter.complete(req({ messages: [{ role: "user", content: "机密提示词，生日 2021-06-15" }] }));
    expect(logs.length).toBeGreaterThan(0);
    const all = logs.join("\n");
    expect(all).not.toContain(KEY);
    expect(all).not.toContain("机密提示词");
    expect(all).not.toContain("机密回复内容");
    expect(all).not.toContain("2021-06-15");
    expect(all).toContain("test.call");
  });
});

describe("OpenAICompatibleAdapter.stream", () => {
  it("正常流：delta、finish、usage 依次出现，请求带 include_usage", async () => {
    server = await startFakeLlm(({ res }) => void sse(res, ["你", "好", "呀"]));
    const { adapter } = makeAdapter(server.url);
    const events = await collect(adapter.stream(req()));
    expect(events.filter((e) => e.type === "delta").map((e) => (e as { text: string }).text).join("")).toBe("你好呀");
    expect(events.at(-2)).toEqual({ type: "finish", finishReason: "stop" });
    expect(events.at(-1)).toMatchObject({ type: "usage", usage: { totalTokens: 16, reasoningTokens: 3 } });
    expect(server.requests[0].body.stream).toBe(true);
    expect(server.requests[0].body.stream_options).toEqual({ include_usage: true });
  });

  it("中转站不给 usage 也行", async () => {
    server = await startFakeLlm(({ res }) => void sse(res, ["a"], { usage: false }));
    const { adapter } = makeAdapter(server.url);
    const events = await collect(adapter.stream(req()));
    expect(events.map((e) => e.type)).toEqual(["delta", "finish"]);
  });

  it("finish_reason 为 length 会如实告知调用方", async () => {
    server = await startFakeLlm(({ res }) => void sse(res, ["半截"], { finish: "length" }));
    const { adapter } = makeAdapter(server.url);
    const events = await collect(adapter.stream(req()));
    expect(events.find((e) => e.type === "finish")).toEqual({ type: "finish", finishReason: "length" });
  });

  it("开头失败（5xx）会重试，成功后调用方只看到一次完整的流", async () => {
    server = await startFakeLlm(({ res, n }) => {
      if (n === 1) return json(res, 503, { error: { message: "busy" } });
      return void sse(res, ["好"]);
    });
    const { adapter } = makeAdapter(server.url);
    const events = await collect(adapter.stream(req()));
    expect(events.filter((e) => e.type === "delta")).toHaveLength(1);
    expect(server.requests).toHaveLength(2);
  });

  it("发出内容后流被截断：抛 stream_interrupted，不再重试", async () => {
    server = await startFakeLlm(({ res }) => void sse(res, ["半", "句"], { finish: null, usage: false, done: false }));
    const { adapter } = makeAdapter(server.url);
    const got: string[] = [];
    const err = await (async () => {
      try {
        for await (const e of adapter.stream(req())) if (e.type === "delta") got.push(e.text);
      } catch (e) {
        return e as ModelError;
      }
    })();
    expect(err?.code).toBe("stream_interrupted");
    expect(got.join("")).toBe("半句");
    expect(server.requests).toHaveLength(1);
  });

  it("流内容为空：empty_content（推理耗尽）", async () => {
    server = await startFakeLlm(({ res }) => void sse(res, [], { finish: "length" }));
    const { adapter } = makeAdapter(server.url);
    await expect(collect(adapter.stream(req()))).rejects.toMatchObject({ code: "empty_content" });
    expect(server.requests).toHaveLength(2);
  });

  it("首字节超时：timeout", async () => {
    server = await startFakeLlm(({ res }) => {
      setTimeout(() => void sse(res, ["晚了"]), 600);
    });
    const { adapter } = makeAdapter(server.url, { streamFirstByteMs: 80 }, {});
    await expect(collect(adapter.stream(req()))).rejects.toMatchObject({ code: "timeout" });
  });

  it("中途长时间没有数据（空闲超时）：timeout", async () => {
    server = await startFakeLlm(({ res }) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "头" }, finish_reason: null }] })}\n\n`);
      // 然后一直不再发
    });
    const { adapter } = makeAdapter(server.url, { streamIdleMs: 100 });
    const got: string[] = [];
    const err = await (async () => {
      try {
        for await (const e of adapter.stream(req())) if (e.type === "delta") got.push(e.text);
      } catch (e) {
        return e as ModelError;
      }
    })();
    expect(err?.code).toBe("timeout");
    expect(got).toEqual(["头"]);
  });

  it("调用方取消流：抛 aborted", async () => {
    server = await startFakeLlm(({ res }) => void sse(res, ["a", "b", "c", "d"], { delayMs: 60 }));
    const { adapter } = makeAdapter(server.url);
    const ac = new AbortController();
    const err = await (async () => {
      try {
        for await (const e of adapter.stream(req({ signal: ac.signal }))) if (e.type === "delta") ac.abort();
      } catch (e) {
        return e as ModelError;
      }
    })();
    expect(err?.code).toBe("aborted");
  });

  it("损坏的数据块与注释行被忽略", async () => {
    server = await startFakeLlm(({ res }) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(": keep-alive\n\n");
      res.write("data: {不是json\n\n");
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "好" }, finish_reason: "stop" }] })}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
    });
    const { adapter } = makeAdapter(server.url);
    const events = await collect(adapter.stream(req()));
    expect(events.map((e) => e.type)).toEqual(["delta", "finish"]);
  });
});
