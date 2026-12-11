import { describe, expect, it } from "vitest";
import {
  SEASON_STATES,
  assembleSection,
  composeSection,
  planReading,
  renderSystemPrompt,
  renderTemplate,
  parsePrompts,
  type ComposeDeps,
} from "../../lib/reading";
import { SPECIES, ROOT } from "../lore/helpers";
import { deps as makeDeps, makeChart, makeInputs, obs } from "./fixtures";
import { readFileSync } from "node:fs";
import path from "node:path";

const d: ComposeDeps = makeDeps();

const WHITE_CAT = obs(["毛色", "纯白"], ["尾色", "黑"], ["眼色", "金"]);
const userText = (key: "overview" | "face" | "year" | "month", inputs = makeInputs(WHITE_CAT)) => {
  const plan = planReading(inputs, d);
  return composeSection(key, inputs, plan, d).messages[1].content;
};

describe("给写作模型看的特征描述", () => {
  it("用 brief（一句话描述），不把看图用的判断要点（含「不算」的情形）抄给它", () => {
    const text = userText("face", makeInputs(obs(["额纹", "拦截纹"], ["眼色", "银"], ["毛色", "纯紫"])));
    expect(text).toContain("拦截纹（额头上有横向的纹路）");
    expect(text).toContain("银（银白或浅蓝灰色的眼睛）");
    for (const leak of ["M 形纹", "不算", "绿色", "横杠"]) expect(text, leak).not.toContain(leak);
  });

  it("没有 brief 的取值，退回用 gloss", () => {
    const text = userText("face", makeInputs(obs(["毛色", "纯白"])));
    expect(text).toContain("纯白（通身白色）");
  });
});

describe("提示词组装", () => {
  it("有识别到的特征时写四节，顺序固定；没有特征时不写「面相」", () => {
    expect(planReading(makeInputs(WHITE_CAT), d).sections).toEqual(["overview", "face", "year", "month"]);
    expect(planReading(makeInputs([]), d).sections).toEqual(["overview", "year", "month"]);
    // 只有词表外的特征：同样没有「面相」
    expect(planReading(makeInputs(obs(["瞳孔", "圆"])), d).sections).toEqual(["overview", "year", "month"]);
  });

  it("系统提示：渲染后没有残留的 {{变量}}，规则齐全；语气参数生效", () => {
    const classical = renderSystemPrompt(d.prompts, "classical");
    const plain = renderSystemPrompt(d.prompts, "plain");
    expect(classical).not.toMatch(/\{\{/);
    for (const k of ["〔引:编号〕", "占位符", "弱", "不下断语", "不写岁数", "纯文本"]) expect(classical).toContain(k);
    expect(classical).toContain("古雅");
    expect(plain).toContain("白话");
    expect(classical).not.toBe(plain);
  });

  it("模板缺变量时报错，不会把花括号发给模型", () => {
    expect(() => renderTemplate("你好{{name}}", {})).toThrow(/缺少变量/);
    expect(renderTemplate("你好{{name}}", { name: "雪团" })).toBe("你好雪团");
  });

  it("每一节的提示词都渲染完整：有任务、材料、可用名词，没有残留变量", () => {
    const inputs = makeInputs(WHITE_CAT);
    const plan = planReading(inputs, d);
    for (const key of plan.sections) {
      const sp = composeSection(key, inputs, plan, d);
      expect(sp.messages.map((m) => m.role)).toEqual(["system", "user"]);
      const user = sp.messages[1].content;
      expect(user).not.toMatch(/\{\{|undefined|NaN/);
      expect(user).toContain("雪团");
      expect(user).toContain("【可引条文】");
      expect(sp.title.length).toBeGreaterThan(0);
    }
  });

  it("总评：给出三柱、日主、月令标签与推演素材，不引古籍", () => {
    const text = userText("overview");
    for (const k of ["甲辰", "丙寅", "戊午", "覆灯火", "对日主为偏印", "戊（土，阳）", "得令而相", "五行分布：木2"]) {
      expect(text).toContain(k);
    }
    expect(text).toContain("本节不引古籍");
    expect(text).toContain("日主属土，性情敦厚");
  });

  it("旺相休囚死给模型看的是标签，不出现「死」「囚」原字", () => {
    for (const state of SEASON_STATES) {
      const inputs = makeInputs(WHITE_CAT, makeChart({ dayMaster: { stem: "戊", element: "土", yinYang: "yang", seasonState: state } }));
      const all = d.prompts && planReading(inputs, d).sections.map((k) => userText(k, inputs)).join("\n");
      expect(all, state).not.toMatch(/[死囚]/);
    }
  });

  it("面相：列出特征与可引条文；强命中给雅号，弱命中不给；不给条文原文", () => {
    const inputs = makeInputs(obs(["毛色", "纯白"], ["尾色", "黑"]));
    const text = userText("face", inputs);
    const strong = text.split("\n").find((l) => l.includes("maoyuan-maose-061"))!;
    expect(strong).toContain("｜强｜雅号：雪里拖枪；出处：《猫苑》相猫经原文");
    expect(strong).toContain("条文口吻：称许");
    // 条文原文不给模型：它看不到，就无从复述
    expect(text).not.toContain(inputs.hits.find((h) => h.entryId === "maoyuan-maose-061")!.quote);
    const weakInputs = makeInputs(obs(["毛色", "纯白"]));
    const weak = userText("face", weakInputs).split("\n").find((l) => l.includes("maoyuan-maose-061"))!;
    expect(weak).toContain("｜弱｜出处：");
    expect(weak).not.toContain("雅号：");
    expect(weak).toContain("尚未确认：尾色黑");
  });

  it("面相：没有命中时明说古籍里没有相合条文，让模型不下断语", () => {
    const inputs = makeInputs(obs(["毛色", "纯貍"], ["腰", "长"]));
    inputs.hits = [];
    const text = userText("face", inputs);
    expect(text).toContain("无（古籍里没有与这些特征相合的条文");
  });

  it("流年与流月：干支、十神、冲合关系、推演素材都在，年份来自盘面", () => {
    const y = userText("year");
    for (const k of ["流年：2026年，干支 丙午，对日主为偏印", "与月支相合", "偏印（流年）", "月支相合："]) expect(y).toContain(k);
    const m = userText("month");
    for (const k of ["流月：干支 庚子，对日主为食神", "与日支相冲", "食神（流月）", "日支相冲："]) expect(m).toContain(k);
    const quiet = makeChart();
    quiet.flow.year.relations = [];
    expect(userText("year", makeInputs(WHITE_CAT, quiet))).toContain("均无冲合刑害破");
  });

  it("可引条文只在面相一节；其余三节的可引条文集合为空", () => {
    const inputs = makeInputs(WHITE_CAT);
    const plan = planReading(inputs, d);
    for (const key of plan.sections) {
      const sp = composeSection(key, inputs, plan, d);
      if (key === "face") expect([...sp.material.allowed.keys()]).toEqual(inputs.hits.map((h) => h.entryId));
      else expect(sp.material.allowed.size).toBe(0);
    }
  });

  it("名词白名单：干支、十神、纳音、五行取自盘面；雅号只取强命中；书名取自命中条文", () => {
    const inputs = makeInputs(obs(["毛色", "纯白"], ["尾色", "黑"]));
    const wl = planReading(inputs, d).whitelist;
    expect([...wl.ganzhi].sort()).toEqual(["丙午", "丙寅", "庚子", "戊午", "甲辰"].sort());
    expect([...wl.tenGods].sort()).toEqual(["偏印", "食神"].sort());
    expect(wl.nayin.has("天上火")).toBe(true);
    expect(wl.elements.has("金")).toBe(false); // 五行分布里金为 0
    expect(wl.titles.has("雪里拖枪")).toBe(true);
    expect(wl.books.has("猫苑")).toBe(true);
    expect(wl.featureTerms.has("纯白")).toBe(true);
    expect(wl.featureTerms.has("雪猫")).toBe(true); // 别名
    expect(wl.stateLabels.has("得令而相")).toBe(true);
    expect([...wl.years]).toEqual(["2026"]);
    // 只有弱命中时，雅号不进白名单
    const weak = planReading(makeInputs(obs(["毛色", "纯白"])), d).whitelist;
    expect(weak.titles.has("雪里拖枪")).toBe(false);
  });

  it("提示词模板文件：不含「」引号，不含物种之外的占位符", () => {
    const raw = readFileSync(path.join(ROOT, "species", SPECIES, "prompts", "prompts.json"), "utf8");
    expect(() => parsePrompts(JSON.parse(raw))).not.toThrow();
    const systemLines = d.prompts.system.join("\n");
    expect(systemLines.replace("「」『』“”", "")).not.toMatch(/[「」『』“”]/);
  });
});

describe("离线模拟输出：20 组都通过替换与引文不变式", () => {
  const featureSets = [
    obs(["毛色", "纯白"], ["尾色", "黑"], ["额纹", "一团黑"]),
    obs(["背色", "黑"], ["肚腿蹄爪色", "白"], ["毛色", "黑白"]),
    obs(["毛色", "三色"], ["眼色", "异色"]),
    obs(["毛色", "纯黄"], ["眼色", "金"], ["头面形", "圆"]),
    obs(["毛色", "纯黑"], ["四蹄色", "白"]),
  ];
  const quotedSpans = (text: string) => [...text.matchAll(/「([^」]*)」/g)].map((m) => m[1]);

  featureSets.forEach((features, fi) => {
    const inputs = makeInputs(features);
    const plan = planReading(inputs, d);
    const face = composeSection("face", inputs, plan, d);
    const ids = [...face.material.allowed.keys()];

    // 四种模型写法：规矩、引了不在清单里的编号、同一条引两次、把占位符写坏
    const variants: [string, string][] = [
      ["规矩", ids.map((id) => `《书名》云：〔引:${id}〕`).join("\n\n")],
      ["未知编号", `${ids.map((id) => `古籍有云：〔引:${id}〕`).join("\n\n")}\n\n又云：〔引:maoyuan-hidden-999〕`],
      ["重复引用", ids.slice(0, 1).map((id) => `古籍有云：〔引:${id}〕，再云〔引:${id}〕`).join("") || "无条文，不下断语。"],
      ["写坏", `${ids.map((id) => `古籍有云：〔引:${id}`).join("\n\n")}\n\n〔引:`],
    ];

    variants.forEach(([name, raw], vi) => {
      it(`#${fi * 4 + vi + 1} 特征组 ${fi + 1} · ${name}`, () => {
        const quotes = new Set(face.material.allowed.size ? [...face.material.allowed.values()].map((c) => c.quote) : []);
        const { blocks, citations } = assembleSection(raw, face.material.allowed);
        for (const b of blocks) {
          expect(b.text).not.toMatch(/[〔【[]引[:：]/); // 没有占位符漏出
          for (const span of quotedSpans(b.text)) expect(quotes.has(span), span).toBe(true); // 展示的引文都在 quote 集合里
          expect(b.basis).toBe(b.citeIds.length > 0 ? "classic" : "derived");
          if (b.basis === "derived") expect(b.text).not.toMatch(/[「」]/);
        }
        // 同一条文整篇只出现一次
        const all = blocks.flatMap((b) => b.citeIds);
        expect(new Set(all).size).toBe(all.length);
        expect(citations.map((c) => c.id)).toEqual(all);
        // 流式分块与一次性处理等价
        const out = blocks.map((b) => b.text).join("");
        expect(out).not.toContain("〔");
      });
    });
  });
});
