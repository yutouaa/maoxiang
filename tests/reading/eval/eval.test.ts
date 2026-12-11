// 解读评测套件（T5-7）：30 组固定输入，用录制的真实模型输出回放，逐组断言，再与入库的基线比对。
// CI 只回放，不联网、不要密钥。录制与基线怎么更新见 docs/reading-rules.md 第 7 节。
import { describe, expect, it } from "vitest";
import { ModelError } from "../../../lib/contracts";
import { createScriptedModel } from "../../../lib/platform/model/scripted";
import { loadCases, loadBaseline, contextOf, runCase, checkRun, summarize, describeDiff, replayAdapter, rechunked, type CaseRun, type CaseSummary } from "./lib";

const cases = loadCases();
const baseline = loadBaseline();
const REFRESH = "录制过期：提示词、输入或古籍数据变了。用 `npx tsx scripts/reading-eval.ts record` 重新录制（要有 LLM_* 配置）";

const replayed = new Map<string, { run: CaseRun; misses: string[] }>();
async function replay(id: string): Promise<{ run: CaseRun; misses: string[] }> {
  let hit = replayed.get(id);
  if (!hit) {
    const c = cases.find((x) => x.id === id);
    if (!c) throw new Error(`没有这一组：${id}`);
    const { adapter, misses } = replayAdapter();
    hit = { run: await runCase(c, adapter), misses };
    replayed.set(id, hit);
  }
  return hit;
}

describe("评测集本身", () => {
  it("30 组，编号不重复，三种生日模式、三种性别都有", () => {
    expect(cases).toHaveLength(30);
    expect(new Set(cases.map((c) => c.id)).size).toBe(30);
    expect(new Set(cases.map((c) => c.input.birth.mode))).toEqual(new Set(["exact", "year_month", "adoption"]));
    expect(new Set(cases.map((c) => c.input.sex))).toEqual(new Set(["male", "female", "unknown"]));
  });

  it("特征覆盖：有没有特征的、没有古籍命中的、命中很多的", () => {
    const hits = cases.map((c) => contextOf(c).lore.hits.length);
    expect(cases.some((c) => c.features.features.length === 0)).toBe(true);
    expect(hits.some((n) => n === 0)).toBe(true);
    expect(hits.some((n) => n >= 3)).toBe(true);
    expect(hits.some((n) => n > 0)).toBe(true);
  });

  it("基线与评测集一一对应", () => {
    expect(Object.keys(baseline.cases).sort()).toEqual(cases.map((c) => c.id).sort());
  });
});

describe("回放录制的真实模型输出：逐组断言", () => {
  for (const c of cases) {
    it(`${c.id} ${c.input.name}（${c.label}）`, async () => {
      const { run, misses } = await replay(c.id);
      expect(misses, REFRESH).toEqual([]);
      expect(checkRun(c, run)).toEqual([]);
    });
  }
});

describe("回归基线", () => {
  it("每一组的结果（来源、重试、引文、正文摘要）与基线一致", async () => {
    const diffs: string[] = [];
    for (const c of cases) {
      const { run } = await replay(c.id);
      const d = describeDiff(c.id, baseline.cases[c.id], summarize(run));
      if (d) diffs.push(d);
    }
    expect(
      diffs,
      "输出变了。如果是有意的（写作器、校验器、短语库改动），用 `npx tsx scripts/reading-eval.ts baseline` 更新基线并在 PR 里说明；提示词变了则要重新录制",
    ).toEqual([]);
  });

  it("降级到规则版的不超过一成，且没有因模型出错或超时降级的", async () => {
    const list: CaseSummary[] = [];
    for (const c of cases) list.push(summarize((await replay(c.id)).run));
    const rules = list.filter((s) => s.generatedBy === "rules");
    expect(rules.length).toBeLessThanOrEqual(Math.floor(cases.length * 0.1));
    expect(rules.filter((s) => s.degradedReason !== "critic")).toEqual([]);
  });
});

describe("流式分块边界不影响结果", () => {
  for (const size of [1, 3, 7]) {
    it(`重新切成每块 ${size} 个字：正文不变，送出的每一块都没有占位符残留`, async () => {
      for (const c of cases) {
        const { adapter, misses } = replayAdapter();
        const run = await runCase(c, rechunked(adapter, size));
        const want = baseline.cases[c.id];
        if (misses.length > 0) {
          // 第一节边写边查，被中途掐断时重试请求里带的违规说明取决于掐断的位置，换了分块就对不上录制。
          // 只有录制时本来就重试过的组允许这样，而且只会是第一节。
          expect(want.retried, `${c.id} 分块 ${size}：${REFRESH}`).toBe(true);
          expect(misses.every((m) => m === "reading.overview"), c.id).toBe(true);
          continue;
        }
        expect(checkRun(c, run), `${c.id} 分块 ${size}`).toEqual([]);
        const got = summarize(run);
        expect({ id: c.id, sha: got.sha256, by: got.generatedBy, cites: got.citeIds }).toEqual({
          id: c.id,
          sha: want.sha256,
          by: want.generatedBy,
          cites: want.citeIds,
        });
      }
    });
  }
});

describe("模型出故障：30 组都要得到合格的规则版", () => {
  const failures: [string, string, () => unknown][] = [
    ["模型 500", "model_error", () => new ModelError("http_error", "模型服务返回 HTTP 500", 500)],
    ["超时", "timeout", () => new ModelError("timeout", "请求超时")],
    ["输出不是文字（JSON 垃圾）", "critic", () => '{"choices":[],"error":{"message":"oops"}}'],
    ["输出为空（按模型出错处理）", "model_error", () => ""],
  ];
  for (const [label, reason, make] of failures) {
    it(label, async () => {
      for (const c of cases) {
        const model = createScriptedModel({
          provider: "scripted",
          model: "scripted-1",
          handler: () => make() as never,
        });
        const run = await runCase(c, model);
        expect(run.reading.generatedBy, c.id).toBe("rules");
        expect(run.reading.degradedReason, c.id).toBe(reason);
        expect(checkRun(c, run), c.id).toEqual([]);
      }
    });
  }

  it("预算用尽（rulesOnly）：一次模型都不调，规则版同样合格", async () => {
    for (const c of cases) {
      let calls = 0;
      const model = createScriptedModel({
        provider: "scripted",
        model: "scripted-1",
        handler: () => {
          calls += 1;
          return "不该被调用";
        },
      });
      const run = await runCase(c, model, { ctx: { rulesOnly: "budget" } });
      expect(calls, c.id).toBe(0);
      expect(run.reading.degradedReason, c.id).toBe("budget");
      expect(checkRun(c, run), c.id).toEqual([]);
    }
  });

  it("规则版固定输入得到固定输出", async () => {
    for (const c of cases.slice(0, 8)) {
      const once = await runCase(c, createScriptedModel({ provider: "s", model: "s", handler: () => "" }), { ctx: { rulesOnly: "budget" } });
      const twice = await runCase(c, createScriptedModel({ provider: "s", model: "s", handler: () => "" }), { ctx: { rulesOnly: "budget" } });
      expect(summarize(twice).sha256).toBe(summarize(once).sha256);
    }
  });
});
