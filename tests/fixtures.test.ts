import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  chartSchema,
  checkEventSequence,
  checkPetInputAgainstClock,
  checkReadingInvariants,
  featuresSchema,
  loreResultSchema,
  petInputSchema,
  readingRecordSchema,
  readingSchema,
} from "@/lib/contracts";
import { allCatFixtures, featuresEmptyFixture, featuresRejectedFixture } from "@/fixtures";
import { readFixtureEvents } from "@/fixtures/node";

const lorePath = (f: string) => path.join(process.cwd(), "species", "cat", "lore", f);
const quotes = new Map<string, { quote: string; polarity: string; site_hidden?: boolean }>();
for (const f of ["03-条目-猫苑.json", "03-条目-猫乘.json"]) {
  for (const e of JSON.parse(readFileSync(lorePath(f), "utf8")) as { id: string; quote: string; polarity: string; site_hidden?: boolean }[]) {
    quotes.set(e.id, e);
  }
}

const BANNED = /改运|消灾|化煞|大师|疾病|死亡|绝症/;

describe("fixtures 通过契约校验", () => {
  it("三组猫样例，三种生日模式各一", () => {
    expect(allCatFixtures.map((s) => s.input.birth.mode).sort()).toEqual(["adoption", "exact", "year_month"]);
  });

  for (const s of allCatFixtures) {
    describe(s.dir, () => {
      it("input、chart、features、lore、reading、record 都通过 schema", () => {
        expect(petInputSchema.parse(s.input)).toBeTruthy();
        expect(chartSchema.parse(s.chart)).toBeTruthy();
        expect(featuresSchema.parse(s.features)).toBeTruthy();
        expect(loreResultSchema.parse(s.lore)).toBeTruthy();
        expect(readingSchema.parse(s.reading)).toBeTruthy();
        expect(readingSchema.parse(s.readingDegraded)).toBeTruthy();
        expect(readingRecordSchema.parse(s.record)).toBeTruthy();
      });

      it("输入符合与时钟有关的规则（以样例时钟为准）", () => {
        expect(checkPetInputAgainstClock(s.input, new Date("2026-12-10T02:00:00Z"))).toEqual([]);
      });

      it("record 与单独的文件一致，且不含生日", () => {
        expect(s.record.chart).toEqual(s.chart);
        expect(s.record.features).toEqual(s.features);
        expect(s.record.lore).toEqual(s.lore);
        expect(s.record.reading).toEqual(s.reading);
        expect(s.record.input).toEqual({ name: s.input.name, sex: s.input.sex, mode: s.input.birth.mode });
        expect(Object.keys(s.record.input).sort()).toEqual(["mode", "name", "sex"]);
      });

      it("盘面与输入的模式一致，hour 为 null", () => {
        expect(s.chart.mode).toBe(s.input.birth.mode);
        expect(s.chart.pillars.hour).toBeNull();
      });

      it("命中条文的引文逐字等于古籍数据，且都在可展示集里", () => {
        expect(s.lore.hits.length).toBeGreaterThan(0);
        for (const h of s.lore.hits) {
          const entry = quotes.get(h.entryId);
          expect(entry, `${h.entryId} 不在古籍数据里`).toBeTruthy();
          expect(h.quote).toBe(entry!.quote);
          expect(entry!.site_hidden).not.toBe(true);
          expect(entry!.polarity).not.toBe("贬");
        }
      });

      it("解读的引文不变式成立，措辞没有越界词", () => {
        for (const r of [s.reading, s.readingDegraded]) {
          expect(checkReadingInvariants(r)).toEqual([]);
          for (const sec of r.sections) for (const b of sec.blocks) expect(b.text).not.toMatch(BANNED);
          for (const c of r.citations) expect(c.quote).toBe(quotes.get(c.id)!.quote);
        }
      });

      it("事件流序列合规，reading 事件与 reading.json 一致", () => {
        const normal = readFixtureEvents(s);
        const degraded = readFixtureEvents(s, "degraded");
        expect(checkEventSequence(normal)).toEqual([]);
        expect(checkEventSequence(degraded)).toEqual([]);
        expect(normal.find((e) => e.type === "reading")?.data).toEqual(s.reading);
        expect(degraded.find((e) => e.type === "degraded")).toBeTruthy();
        expect(degraded.find((e) => e.type === "reading")?.data).toEqual(s.readingDegraded);
      });

      it("delta 拼起来等于 reading 的各块文字", () => {
        const events = readFixtureEvents(s);
        const bySection = new Map<string, string>();
        for (const e of events) if (e.type === "delta") bySection.set(e.data.sectionKey, (bySection.get(e.data.sectionKey) ?? "") + e.data.text);
        for (const sec of s.reading.sections) {
          expect(bySection.get(sec.key)).toBe(sec.blocks.map((b) => b.text).join(""));
        }
      });
    });
  }

  it("交节日与代用的标注出现在对应样例里", () => {
    const [exact, ym, adoption] = [allCatFixtures[0], allCatFixtures[1], allCatFixtures[2]].map((s) => s.chart);
    expect(exact.boundary.jieDay).toBe(false);
    expect(ym.pillars.day.source).toBe("substitute");
    expect(ym.warnings.length).toBeGreaterThan(0);
    expect(adoption.boundary).toMatchObject({ jieDay: true, term: "立春" });
    expect(adoption.pillars.year.source).toBe("adoption");
  });

  it("被拒与空的识别结果样例", () => {
    expect(featuresSchema.parse(featuresRejectedFixture).status).toBe("rejected");
    expect(featuresRejectedFixture.quality?.reasons.length).toBeGreaterThan(0);
    expect(featuresSchema.parse(featuresEmptyFixture).quality).toBeNull();
  });
});
