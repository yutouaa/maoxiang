import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import {
  type ModelAdapter,
  type ModelRequest,
  type ModelResult,
  type ModelStreamEvent,
  type ModelUsage,
} from "@/lib/contracts";
import { ModelCallError } from "./errors";
import { requestKey } from "./util";

/**
 * 录制与回放：live 时把成功的响应录下来，CI 用 replay 回放，不联网、不要密钥。
 *
 * 录制文件 <purpose>.<请求哈希>.json 只存「模型输出」，不存请求内容（请求里可能有名字、生日、照片）。
 * 键由 purpose 与请求内容的哈希组成：提示词一变键就变，回放会提示「没有录制」，需要用 live 重新录制。
 * 录制用的输入应当是 fixtures 里的演示数据，录好的文件才适合提交进仓库。
 */

export interface Recording {
  kind: "complete" | "stream";
  purpose: string;
  text: string;
  /** 流式录制的分块；回放时原样吐出。 */
  chunks?: string[];
  usage: ModelUsage;
  finishReason: string | null;
  model: string;
}

function fileFor(dir: string, req: ModelRequest): string {
  return path.join(dir, `${requestKey(req)}.json`);
}

export function createRecorder(inner: ModelAdapter, dir: string): ModelAdapter {
  const save = (req: ModelRequest, rec: Recording) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(fileFor(dir, req), JSON.stringify(rec, null, 2) + "\n", "utf8");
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
      for await (const ev of inner.stream(req)) {
        if (ev.type === "delta") chunks.push(ev.text);
        if (ev.type === "finish") finishReason = ev.finishReason;
        if (ev.type === "usage") usage = ev.usage;
        yield ev;
      }
      save(req, { kind: "stream", purpose: req.purpose, text: chunks.join(""), chunks, usage, finishReason, model: inner.info.model });
    },
  };
}

export function createReplayModel(dir: string): ModelAdapter {
  const load = (req: ModelRequest): Recording => {
    const file = fileFor(dir, req);
    if (!existsSync(file)) {
      throw new ModelCallError(
        "not_found",
        `回放目录里没有这次调用的录制（${requestKey(req)}）。提示词或输入变了的话，用 live 模式加 MODEL_RECORD_DIR 重新录制`,
        false,
      );
    }
    return JSON.parse(readFileSync(file, "utf8")) as Recording;
  };
  return {
    info: { provider: "replay", model: "replay", mode: "replay" },
    async complete(req): Promise<ModelResult> {
      const rec = load(req);
      return { text: rec.text, usage: rec.usage, model: rec.model, finishReason: rec.finishReason };
    },
    async *stream(req): AsyncGenerator<ModelStreamEvent> {
      const rec = load(req);
      for (const c of rec.chunks ?? [rec.text]) {
        if (req.signal?.aborted) throw new ModelCallError("aborted", "调用方已取消", false);
        yield { type: "delta", text: c };
      }
      yield { type: "finish", finishReason: rec.finishReason };
      yield { type: "usage", usage: rec.usage };
    },
  };
}
