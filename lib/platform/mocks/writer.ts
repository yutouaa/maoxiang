import type { DegradeReason, ReadingEvent, ReadingWriter } from "@/lib/contracts";
import { MOCK_MODEL_INFO, buildFallbackReading } from "../fallback-reading";

/**
 * 假的解读写作器（mock 模式、E2E、狗桩管线测试用）：不调模型，直接用盘面与条文拼出解读，
 * 按段把文字切成 delta 流出来，让前端的流式界面有东西可演。正式实现是 lib/reading（T5）。
 * 事件序列合文法：(delta)* → [degraded] → reading。
 */
export function createMockReadingWriter(opts: { chunkSize?: number } = {}): ReadingWriter {
  const chunkSize = Math.max(1, opts.chunkSize ?? 16);
  return {
    async *write(ctx): AsyncGenerator<ReadingEvent> {
      const forced: DegradeReason | undefined = ctx.rulesOnly;
      if (forced) {
        yield { type: "degraded", data: { reason: forced, fallback: "rules" } };
        yield { type: "reading", data: buildFallbackReading(ctx, { generatedBy: "rules", degradedReason: forced }) };
        return;
      }
      const reading = buildFallbackReading(ctx, { generatedBy: "llm", degradedReason: null, model: MOCK_MODEL_INFO });
      for (const section of reading.sections) {
        const text = section.blocks.map((b) => b.text).join("");
        const chars = [...text];
        for (let i = 0; i < chars.length; i += chunkSize) {
          if (ctx.signal?.aborted) return;
          yield { type: "delta", data: { sectionKey: section.key, text: chars.slice(i, i + chunkSize).join("") } };
        }
      }
      yield { type: "reading", data: reading };
    },
  };
}
