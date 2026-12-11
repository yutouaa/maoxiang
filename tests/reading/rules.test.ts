import { describe, expect, it } from "vitest";
import { ROOT, SPECIES } from "../lore/helpers";
import { buildBareRules, buildRulesReading, findRedlines, loadCritic, loadRedline, planReading } from "../../lib/reading";
import { SAMPLES, compose, inputsOfCtx, makeCtx } from "./writer-helpers";

const critic = loadCritic(SPECIES, ROOT);
const redline = loadRedline(SPECIES, ROOT);

describe("规则版解读", () => {
  it.each(SAMPLES)("%s：推演文字不含红线词，校验器也认可", (name) => {
    const ctx = makeCtx(name);
    const inputs = inputsOfCtx(ctx);
    const plan = planReading(inputs, compose);
    const rules = buildRulesReading(inputs, plan, compose);
    expect(rules.sections.map((s) => s.key)).toEqual(plan.sections);
    for (const s of rules.sections) {
      const derived = s.blocks.filter((b) => b.basis === "derived").map((b) => b.text);
      expect(findRedlines(derived.join("\n"), redline), `${name}/${s.key}`).toEqual([]);
      // 过一遍校验器：引文块是代码插入的原文，不在校验范围内，所以只送推演块
      const prompt = compose.prompts.sections[s.key];
      const verdict = critic.check({
        key: s.key,
        text: derived.join("\n\n"),
        chars: prompt.chars,
        inputs,
        plan,
        allowed: new Map(),
      });
      const real = verdict.violations.filter((v) => v.rule !== "length");
      expect(real, `${name}/${s.key}：${JSON.stringify(real)}`).toEqual([]);
    }
  });

  it("引文块：恰好一对「」，内容逐字取自条文，强相合在前", () => {
    const ctx = makeCtx("exact");
    const inputs = inputsOfCtx(ctx);
    const rules = buildRulesReading(inputs, planReading(inputs, compose), compose);
    const face = rules.sections.find((s) => s.key === "face");
    const classic = face?.blocks.filter((b) => b.basis === "classic") ?? [];
    expect(classic.length).toBe(inputs.hits.length);
    for (const b of classic) {
      const hit = inputs.hits.find((h) => h.entryId === b.citeIds[0]);
      expect(b.text).toContain(`「${hit?.quote}」`);
      expect([...b.text.matchAll(/「[^」]*」/g)]).toHaveLength(1);
    }
    expect(rules.citations.map((c) => c.id)).toEqual(classic.map((b) => b.citeIds[0]));
  });

  it("弱相合的条文写明「部分相合，仅作参照」，排在强相合之后", () => {
    const ctx = makeCtx("exact");
    const inputs = inputsOfCtx(ctx);
    const weak = { ...inputs.hits[0], entryId: "weak-demo", strength: "partial" as const, quote: "示例引文" };
    const mixed = { ...inputs, hits: [weak, ...inputs.hits] };
    const rules = buildRulesReading(mixed, planReading(mixed, compose), compose);
    const classic = rules.sections.find((s) => s.key === "face")?.blocks.filter((b) => b.basis === "classic") ?? [];
    expect(classic.at(-1)?.text).toContain("部分相合，仅作参照");
    expect(classic[0].text).not.toContain("部分相合");
  });

  it("有特征但没有相合条文：如实说古籍里没有，不下断语", () => {
    const ctx = makeCtx("exact");
    const inputs = { ...inputsOfCtx(ctx), hits: [] };
    const rules = buildRulesReading(inputs, planReading(inputs, compose), compose);
    const face = rules.sections.find((s) => s.key === "face");
    expect(face?.blocks.every((b) => b.basis === "derived")).toBe(true);
    expect(face?.blocks.at(-1)?.text).toBe(compose.prompts.rules.noLore);
    expect(rules.citations).toEqual([]);
  });

  it("没有任何特征：没有面相一节", () => {
    const ctx = makeCtx("exact", { features: null });
    const inputs = { ...inputsOfCtx(ctx), hits: [] };
    const rules = buildRulesReading(inputs, planReading(inputs, compose), compose);
    expect(rules.sections.map((s) => s.key)).toEqual(["overview", "year", "month"]);
  });

  it("每一节都有结尾说明是推演", () => {
    const ctx = makeCtx("exact");
    const inputs = inputsOfCtx(ctx);
    const rules = buildRulesReading(inputs, planReading(inputs, compose), compose);
    for (const s of rules.sections.filter((x) => x.key !== "face")) {
      expect(s.blocks.at(-1)?.text).toBe(compose.prompts.rules.derivedNote);
    }
  });

  it("同一输入，结果相同", () => {
    const inputs = inputsOfCtx(makeCtx("yearMonth"));
    const plan = planReading(inputs, compose);
    expect(buildRulesReading(inputs, plan, compose)).toEqual(buildRulesReading(inputs, plan, compose));
  });

  it("最简兜底只用盘面上的字，也符合不写红线词", () => {
    const rules = buildBareRules(inputsOfCtx(makeCtx("exact")));
    expect(rules.sections).toHaveLength(1);
    expect(findRedlines(rules.sections[0].blocks[0].text, redline)).toEqual([]);
  });
});
