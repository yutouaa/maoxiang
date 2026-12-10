import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

/** 本地假的 OpenAI 兼容服务：测试适配器的重试、超时、流式与错误处理，不联网。 */
export interface FakeRequest {
  url: string;
  headers: IncomingMessage["headers"];
  body: Record<string, unknown>;
}

export interface FakeLlm {
  url: string;
  requests: FakeRequest[];
  close(): Promise<void>;
}

export type FakeHandler = (call: { n: number; body: Record<string, unknown>; res: ServerResponse; req: IncomingMessage }) => void | Promise<void>;

export async function startFakeLlm(handler: FakeHandler): Promise<FakeLlm> {
  const requests: FakeRequest[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      let body: Record<string, unknown> = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
      } catch {
        /* 空请求体 */
      }
      requests.push({ url: req.url ?? "", headers: req.headers, body });
      void handler({ n: requests.length, body, res, req });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export const json = (res: ServerResponse, status: number, payload: unknown): void => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(payload));
};

export const completion = (content: string, extra: Record<string, unknown> = {}) => ({
  id: "x",
  model: "fake-model",
  choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
  usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30, completion_tokens_details: { reasoning_tokens: 5 } },
  ...extra,
});

/** 写一个 SSE 流：pieces 逐块发出，可选结束原因、usage 与 [DONE]。 */
export function sse(
  res: ServerResponse,
  pieces: string[],
  opts: { finish?: string | null; usage?: boolean; done?: boolean; delayMs?: number } = {},
): Promise<void> {
  const { finish = "stop", usage = true, done = true, delayMs = 0 } = opts;
  res.writeHead(200, { "content-type": "text/event-stream" });
  const chunk = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
  return (async () => {
    for (const p of pieces) {
      chunk({ choices: [{ index: 0, delta: { content: p }, finish_reason: null }] });
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    }
    if (finish) chunk({ choices: [{ index: 0, delta: {}, finish_reason: finish }] });
    if (usage) chunk({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 9, total_tokens: 16, completion_tokens_details: { reasoning_tokens: 3 } } });
    if (done) res.write("data: [DONE]\n\n");
    res.end();
  })();
}
