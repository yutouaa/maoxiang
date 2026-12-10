import { createHash } from "node:crypto";
import type { ModelMessage, ModelRequest, ModelUsage } from "@/lib/contracts";

export const DEFAULT_MAX_OUTPUT_TOKENS = 1024;

export const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

/** 把中转站返回的 usage 规整为统一形状；缺失的字段为 null。 */
export function normalizeUsage(raw: unknown): ModelUsage | null {
  if (!raw || typeof raw !== "object") return null;
  const u = raw as Record<string, unknown>;
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const details = (u.completion_tokens_details ?? {}) as Record<string, unknown>;
  const usage: ModelUsage = {
    promptTokens: num(u.prompt_tokens),
    completionTokens: num(u.completion_tokens),
    reasoningTokens: num(details.reasoning_tokens),
    totalTokens: num(u.total_tokens),
  };
  return Object.values(usage).every((v) => v === null) ? null : usage;
}

/** 从可能带说明文字或代码围栏的模型输出里取出 JSON 文本；取不出来返回 null。 */
export function extractJson(text: string): string | null {
  const tryParse = (s: string): string | null => {
    try {
      JSON.parse(s);
      return s;
    } catch {
      return null;
    }
  };
  const trimmed = text.trim();
  const direct = tryParse(trimmed);
  if (direct !== null) return direct;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced) {
    const inner = tryParse(fenced[1].trim());
    if (inner !== null) return inner;
  }
  const first = trimmed.search(/[{[]/);
  if (first !== -1) {
    const open = trimmed[first];
    const close = open === "{" ? "}" : "]";
    const last = trimmed.lastIndexOf(close);
    if (last > first) return tryParse(trimmed.slice(first, last + 1));
  }
  return null;
}

/**
 * 请求的稳定键：purpose 加上请求内容的哈希，图片只取其哈希。
 * 录制与回放用它配对；录制文件不保存请求内容（里面可能有名字、生日、照片）。
 */
export function requestKey(req: ModelRequest): string {
  const messages = req.messages.map((m: ModelMessage) => ({
    role: m.role,
    content:
      typeof m.content === "string"
        ? m.content
        : m.content.map((p) => (p.type === "image" ? { type: "image", sha: sha256(p.dataUrl).slice(0, 16) } : p)),
  }));
  const canonical = JSON.stringify({
    purpose: req.purpose,
    messages,
    maxOutputTokens: req.maxOutputTokens ?? null,
    temperature: req.temperature ?? null,
    json: req.json ?? null,
  });
  const slug = req.purpose.replace(/[^a-z0-9._-]/gi, "_").slice(0, 60) || "call";
  return `${slug}.${sha256(canonical).slice(0, 16)}`;
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true },
    );
  });
}
