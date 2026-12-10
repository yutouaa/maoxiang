/**
 * 真模型冒烟：用 .env.local（或当前环境变量）里的 LLM_* 配置，对中转站做四次最小调用，检查适配器行为。
 * 运行：npm run smoke:model
 *
 * 只打印模式、主机名、模型名、耗时、token 用量、文本长度，不打印密钥、完整地址与模型回复内容。
 * 看图那一步用代码合成的小图（纯色块），不涉及任何真实照片。
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { loadModelConfig, describeModelConfig } from "../lib/platform/config";
import { createLogger } from "../lib/platform/log";
import { createModelAdapters } from "../lib/platform/model";

const envFile = path.resolve(import.meta.dirname, "..", ".env.local");
if (existsSync(envFile)) process.loadEnvFile(envFile);

/** 合成一张 64x64 的纯色 PNG（只用 node:zlib，不依赖图像库）。 */
function solidPng(r: number, g: number, b: number, size = 64): string {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: size }, () => [r, g, b]).flat())]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

async function step<T>(name: string, fn: () => Promise<T>, summarize: (v: T) => Record<string, unknown>): Promise<boolean> {
  const t0 = Date.now();
  try {
    const v = await fn();
    console.log(JSON.stringify({ step: name, ok: true, ms: Date.now() - t0, ...summarize(v) }));
    return true;
  } catch (e) {
    const err = e as { code?: string; status?: number; message?: string };
    console.log(JSON.stringify({ step: name, ok: false, ms: Date.now() - t0, code: err.code ?? "unknown", status: err.status ?? null, message: String(err.message ?? e).slice(0, 200) }));
    return false;
  }
}

const config = loadModelConfig();
console.log(JSON.stringify({ config: describeModelConfig(config) }));
if (config.mode !== "live") {
  console.log("当前不是 live 模式（缺 LLM_BASE_URL、LLM_API_KEY、LLM_MODEL 或 MODEL_MODE 不是 live），没有可冒烟的真模型。");
  process.exit(2);
}
const log = createLogger({ level: "warn" });
const { text, vision } = createModelAdapters(config, { log });

const results: boolean[] = [];
results.push(
  await step(
    "complete",
    () => text.complete({ purpose: "smoke.complete", messages: [{ role: "user", content: "用一句话问好。" }], maxOutputTokens: 80 }),
    (r) => ({ chars: r.text.length, finishReason: r.finishReason, usage: r.usage }),
  ),
);
results.push(
  await step(
    "complete-json",
    () =>
      text.complete({
        purpose: "smoke.json",
        messages: [{ role: "user", content: '只输出 JSON：{"ok":true,"n":3}' }],
        maxOutputTokens: 60,
        json: { mode: "object" },
      }),
    (r) => ({ validJson: (() => { try { JSON.parse(r.text); return true; } catch { return false; } })(), usage: r.usage }),
  ),
);
results.push(
  await step(
    "stream",
    async () => {
      let chars = 0;
      let deltas = 0;
      let finish: string | null = null;
      let usage: unknown = null;
      let firstMs: number | null = null;
      const t0 = Date.now();
      for await (const ev of text.stream({ purpose: "smoke.stream", messages: [{ role: "user", content: "写两句关于晴天的话。" }], maxOutputTokens: 200 })) {
        if (ev.type === "delta") {
          deltas++;
          chars += ev.text.length;
          firstMs ??= Date.now() - t0;
        }
        if (ev.type === "finish") finish = ev.finishReason;
        if (ev.type === "usage") usage = ev.usage;
      }
      return { chars, deltas, finish, usage, firstMs };
    },
    (r) => r,
  ),
);
results.push(
  await step(
    "vision",
    () =>
      vision.complete({
        purpose: "smoke.vision",
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: '图片是什么主色？只输出 JSON：{"color":"红|绿|蓝|其他"}' },
              { type: "image", dataUrl: solidPng(220, 30, 30) },
            ],
          },
        ],
        maxOutputTokens: 60,
        json: { mode: "object" },
      }),
    (r) => ({ chars: r.text.length, usage: r.usage }),
  ),
);

const passed = results.filter(Boolean).length;
console.log(JSON.stringify({ summary: { passed, total: results.length } }));
process.exit(passed === results.length ? 0 : 1);
