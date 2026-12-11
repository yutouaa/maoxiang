// 录制器。T1 的 createRecorder 只在流正常读完时才存；写作器的第一节是边写边查，
// 校验不过会中途中止那次请求，那次请求就没有被录下来，回放时对不上。
// 这里的录制器在流被提前掐断时也把已经送出的分块存下来，格式与 T1 的回放器完全兼容。
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ModelAdapter, ModelRequest, ModelUsage } from "../../../lib/contracts";
import type { Recording } from "../../../lib/platform/model/record-replay";
import { requestKey } from "../../../lib/platform/model/util";

export function createFullRecorder(inner: ModelAdapter, dir: string): ModelAdapter {
  const save = (req: ModelRequest, rec: Recording): void => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, `${requestKey(req)}.json`), JSON.stringify(rec, null, 2) + "\n", "utf8");
  };
  return {
    info: inner.info,
    async complete(req) {
      const r = await inner.complete(req);
      save(req, { kind: "complete", purpose: req.purpose, text: r.text, usage: r.usage, finishReason: r.finishReason, model: r.model });
      return r;
    },
    async *stream(req) {
      const chunks: string[] = [];
      let finishReason: string | null = null;
      let usage: ModelUsage = { promptTokens: null, completionTokens: null, reasoningTokens: null, totalTokens: null };
      let failed = false;
      try {
        for await (const ev of inner.stream(req)) {
          if (ev.type === "delta") chunks.push(ev.text);
          if (ev.type === "finish") finishReason = ev.finishReason;
          if (ev.type === "usage") usage = ev.usage;
          yield ev;
        }
      } catch (e) {
        failed = true;
        throw e;
      } finally {
        // 正常读完，或被调用方提前掐断（finishReason 留空）都存；真正出错的不存
        if (!failed && chunks.length > 0) {
          save(req, { kind: "stream", purpose: req.purpose, text: chunks.join(""), chunks, usage, finishReason, model: inner.info.model });
        }
      }
    },
  };
}
