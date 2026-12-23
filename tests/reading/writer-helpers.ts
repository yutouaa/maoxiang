// 写作器测试的公共部分：用 T1 的样例造上下文，用脚本化假模型按「节」回复。
import { catFixtures } from "../../fixtures";
import {
  checkEventSequence,
  checkReadingInvariants,
  fixedClock,
  readingSchema,
  streamEventSchema,
  type ModelRequest,
  type ReadingContext,
  type ReadingEvent,
  type ReadingWriter,
  type StreamEvent,
} from "../../lib/contracts";
import { createLoreMatcher, describeHits } from "../../lib/lore";
import {
  buildRulesReading,
  loadPhrases,
  loadPrompts,
  planReading,
  type ComposeDeps,
  type ReadingInputs,
  type ReadingSectionKey,
} from "../../lib/reading";
import { narratedHits } from "../../lib/reading/facts";
import { createScriptedModel, type ScriptedHandler, type ScriptedResponse } from "../../lib/platform/model/scripted";
import { ROOT, SPECIES } from "../lore/helpers";
import { deps as composeDepsOf } from "./fixtures";

export type SampleName = keyof typeof catFixtures;
export const SAMPLES = Object.keys(catFixtures) as SampleName[];

const matcher = createLoreMatcher({ root: ROOT });
export const compose: ComposeDeps = composeDepsOf();

export function makeCtx(name: SampleName = "exact", extra: Partial<ReadingContext> = {}): ReadingContext {
  const s = catFixtures[name];
  return {
    species: SPECIES,
    input: s.record.input,
    chart: s.chart,
    features: s.features,
    lore: matcher.match(SPECIES, s.features),
    clock: fixedClock("2026-12-10T12:00:00+08:00"),
    ...extra,
  };
}

export function inputsOfCtx(ctx: ReadingContext): ReadingInputs {
  return {
    pet: { name: ctx.input.name, sex: ctx.input.sex },
    chart: ctx.chart,
    features: (ctx.features?.features ?? []).map((f) => ({ ...f })),
    // 与写作器一致：解读里只讲挑出来的那一两条
    hits: narratedHits(describeHits(ctx.species, ctx.lore.hits, ctx.features, { root: ROOT })),
  };
}

/** 一段合格的模型回复：推演节用规则版的文字，面相节按命中条文写占位符。 */
export function goodReply(key: ReadingSectionKey, ctx: ReadingContext): string {
  const inputs = inputsOfCtx(ctx);
  const plan = planReading(inputs, compose);
  const rules = buildRulesReading(inputs, plan, compose);
  if (key !== "face") {
    const section = rules.sections.find((s) => s.key === key);
    if (!section) throw new Error(`没有 ${key} 节`);
    return section.blocks.map((b) => b.text).join("\n\n");
  }
  const seen = rules.sections.find((s) => s.key === "face")?.blocks[0]?.text ?? "";
  const paras = [seen];
  for (const h of inputs.hits) {
    paras.push(
      h.strength === "full"
        ? `《${h.citation.book}》云：〔引:${h.entryId}〕与${inputs.pet.name}相合，可作一说，不必拘泥。`
        : `《${h.citation.book}》云：〔引:${h.entryId}〕只是部分相合，权作参照，不作定论。`,
    );
  }
  return paras.join("\n\n");
}

export const sectionOf = (req: ModelRequest): ReadingSectionKey => req.purpose.replace("reading.", "") as ReadingSectionKey;

/** 按节回复合格文字；overrides 可以按（节，该节第几次调用）改写回复。 */
export function replying(
  ctx: ReadingContext,
  overrides: (key: ReadingSectionKey, nth: number, req: ModelRequest) => ScriptedResponse | undefined = () => undefined,
  chunkSize = 12,
) {
  const counts = new Map<string, number>();
  const handler: ScriptedHandler = (req) => {
    const key = sectionOf(req);
    const nth = counts.get(key) ?? 0;
    counts.set(key, nth + 1);
    return overrides(key, nth, req) ?? goodReply(key, ctx);
  };
  return createScriptedModel({ handler, provider: "scripted", model: "scripted-1", chunkSize });
}

export async function collect(writer: ReadingWriter, ctx: ReadingContext): Promise<ReadingEvent[]> {
  const out: ReadingEvent[] = [];
  for await (const e of writer.write(ctx)) out.push(e);
  return out;
}

/** 补上 lore 与 done，检查整串事件符合契约文法与形状。 */
export function grammarProblems(ctx: ReadingContext, events: ReadingEvent[]): string[] {
  const full: StreamEvent[] = [
    { type: "lore", data: ctx.lore },
    ...events,
    { type: "done", data: { id: "fixtureExact0000001", shareUrl: "/cat/r/fixtureExact0000001" } },
  ];
  const problems = checkEventSequence(full);
  full.forEach((e, i) => {
    const r = streamEventSchema.safeParse(e);
    if (!r.success) problems.push(`第 ${i + 1} 个事件形状不对：${r.error.issues[0]?.message}`);
  });
  return problems;
}

export function readingOf(events: ReadingEvent[]) {
  const e = events.at(-1);
  if (!e || e.type !== "reading") throw new Error("没有以 reading 结束");
  return e.data;
}

export function readingProblems(reading: ReturnType<typeof readingOf>): string[] {
  const parsed = readingSchema.safeParse(reading);
  return parsed.success ? checkReadingInvariants(parsed.data) : parsed.error.issues.map((i) => i.message);
}

export { loadPhrases, loadPrompts };
