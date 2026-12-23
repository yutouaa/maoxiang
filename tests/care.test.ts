// 相处小建议：数据齐全、过红线、按盘面和面相挑得对。
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ELEMENTS, STEMS, TEN_GODS, type ChartJSON, type FeaturesJSON } from "@/lib/contracts";
import { loadCare } from "@/lib/care/load";
import { pickCare, seasonOf } from "@/lib/care/pick";
import type { CareData } from "@/lib/care/types";
import vocab from "@/species/cat/features.json";

const data = loadCare("cat") as CareData;

const chart = (stem: string, element: string, tenGod: string, month: string) =>
  ({ dayMaster: { stem, element }, flow: { month: { tenGod, ganzhi: month } } }) as unknown as ChartJSON;
const feats = (...list: [feature: string, value: string, source?: "model" | "user", confidence?: number][]) =>
  ({ features: list.map(([feature, value, source = "model", confidence = 0.9]) => ({ feature, value, source, confidence })) }) as unknown as FeaturesJSON;

describe("相处小建议的数据", () => {
  it("每个盘面都有话可说：十个日干、五行、十神、十二个月", () => {
    for (const element of ELEMENTS)
      for (const stem of STEMS)
        for (const tenGod of TEN_GODS)
          for (const branch of "子丑寅卯辰巳午未申酉戌亥") {
            const { portrait, tips } = pickCare(data, chart(stem, element, tenGod, `甲${branch}`), null);
            for (const { label, text } of [portrait, ...tips]) {
              expect(text).toBeTruthy();
              expect(label).not.toMatch(/[{}]/);
            }
            expect(tips).toHaveLength(7);
          }
  });

  it("不出现红线词，每句不超过 50 字", () => {
    const redline = JSON.parse(readFileSync(path.join("species", "cat", "prompts", "redline.json"), "utf8")) as { groups: Record<string, string[]> };
    const words = Object.values(redline.groups).flat();
    const texts = [data.stems, ...Object.values(data.elements), data.tenGods, data.seasons].flatMap((g) => Object.values(g)).concat(data.features.map((f) => f.text));
    for (const text of texts) {
      expect(words.filter((w) => text.includes(w)), text).toEqual([]);
      expect(text.length, text).toBeLessThanOrEqual(50);
    }
  });

  it("特征取值都在词表里", () => {
    for (const f of data.features) {
      const spec = vocab.features.find((v) => v.id === f.feature);
      expect(spec?.atoms.some((a) => a.id === f.value), `${f.feature} ${f.value}`).toBe(true);
    }
  });

  it("没有 care.json 的物种就没有这一块", () => {
    expect(loadCare("fixture-dog")).toBeNull();
  });
});

describe("挑哪几条", () => {
  it("月支定时令：寅卯辰春，巳午未夏，申酉戌秋，亥子丑冬", () => {
    expect([..."寅辰巳未申戌亥丑"].map((b) => seasonOf(`甲${b}`))).toEqual(["春", "春", "夏", "夏", "秋", "秋", "冬", "冬"]);
  });

  it("看得见的特征最多两条，按数据里的先后；待核对的不算，手选的算", () => {
    const tail = (f: FeaturesJSON) => pickCare(data, chart("甲", "木", "食神", "庚子"), f).tips.slice(7).map((t) => t.label);
    expect(tail(feats(["尾", "长"], ["毛色", "纯白"], ["耳", "大"]))).toEqual(["白猫", "长尾"]);
    expect(tail(feats(["毛色", "纯黑", "model", 0.4], ["毛", "长", "user", 0]))).toEqual(["长毛"]);
  });
});
