import {
  SCHEMA_VERSION,
  type DegradeReason,
  type ModelInfo,
  type ReadingContext,
  type ReadingJSON,
} from "@/lib/contracts";
import { getSpeciesPack } from "@/lib/species";

/**
 * 最后一道兜底的解读：只用盘面与古籍条文拼出，不调模型、不依赖 T5 的短语库。
 * 用在 mock 模式的写作器，以及真实写作器出了意外（抛异常、事件序列不合文法、reading 不通过校验）时：
 * 保证「任何失败都返回盘面加条文加降级标记」，而不是 5xx。
 * 措辞保持中性；「」只由这里包住条文原文时产生。
 */
const STATE_PHRASE: Record<string, string> = {
  旺: "日主当令而旺",
  相: "日主得令相扶",
  休: "日主处休养之位",
  囚: "日主受制而宜守",
  死: "日主处退藏之位",
};

export const RULES_MODEL: ModelInfo = { provider: "rules", name: "rules", promptVersion: "rules-fallback-v1" };
export const MOCK_MODEL_INFO: ModelInfo = { provider: "mock", name: "mock-writer", promptVersion: "mock-v1" };

/** 最多引用几条古籍。 */
const MAX_CITED = 4;

export function buildFallbackReading(
  ctx: ReadingContext,
  opts: { generatedBy: "llm" | "rules"; degradedReason: DegradeReason | null; model?: ModelInfo },
): ReadingJSON {
  const pack = getSpeciesPack(ctx.species);
  const { chart, input } = ctx;
  const dm = chart.dayMaster;
  const wuxing = Object.entries(chart.elements)
    .filter(([, n]) => n >= 2)
    .map(([k]) => k)
    .join("、");
  const hits = ctx.lore.hits.slice(0, MAX_CITED);
  const flowYear = chart.flow.year;
  const flowMonth = chart.flow.month;

  const faceBlocks: ReadingJSON["sections"][number]["blocks"] =
    hits.length > 0
      ? hits.map((h, i) => ({
          text: `${i === 0 ? "观其相貌，" : "又"}《${h.citation.book}》载：「${h.quote}」`,
          basis: "classic" as const,
          citeIds: [h.entryId],
        }))
      : [
          {
            text: `这位${pack.petTerm}还没有可对照古籍的相貌特征，本节从简；补充毛色、眼色等特征后可得到更完整的说法。`,
            basis: "derived" as const,
            citeIds: [],
          },
        ];

  return {
    schemaVersion: SCHEMA_VERSION,
    species: ctx.species,
    generatedBy: opts.generatedBy,
    degradedReason: opts.degradedReason,
    sections: [
      {
        key: "overview",
        title: "命格总评",
        blocks: [
          {
            text: `${input.name}日主${dm.stem}${dm.element}，生于${chart.pillars.month.branch}月，${STATE_PHRASE[dm.seasonState] ?? "日主平和"}；五行以${wuxing || "各行均衡"}为多。以上据五行生克推演，聊供参考。`,
            basis: "derived",
            citeIds: [],
          },
        ],
      },
      { key: "face", title: "相貌与毛色", blocks: faceBlocks },
      {
        key: "year",
        title: "今年",
        blocks: [
          {
            text: `今年${flowYear.ganzhi}年，对日主为${flowYear.tenGod}，宜守常、重起居。据五行生克推演，不作定论。`,
            basis: "derived",
            citeIds: [],
          },
        ],
      },
      {
        key: "month",
        title: "本月",
        blocks: [
          {
            text: `本月${flowMonth.ganzhi}月（${flowMonth.from} 至 ${flowMonth.to}），对日主为${flowMonth.tenGod}，起居宜规律。据五行生克推演。`,
            basis: "derived",
            citeIds: [],
          },
        ],
      },
    ],
    citations: hits.map((h) => ({
      id: h.entryId,
      quote: h.quote,
      book: h.citation.book,
      layer: h.citation.layer,
      marker: h.citation.marker,
    })),
    critic: { passed: true, retried: false, violations: [] },
    model: opts.model ?? (opts.generatedBy === "rules" ? RULES_MODEL : MOCK_MODEL_INFO),
  };
}
