import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { ART_CREDITS } from "@/components/art/credits";
import { loadTheme, pickCoatGroup } from "@/lib/card/theme";
import { matchCoat } from "@/lib/card/coat";
import { loadCoatPortraits, loadPortraits } from "@/lib/portraits";
import { listSpecies } from "@/lib/species";

const ROOT = process.cwd();
const notices = readFileSync(path.join(ROOT, "THIRD_PARTY_NOTICES.md"), "utf8");

describe("默认照片的登记", () => {
  for (const { id } of listSpecies().filter((p) => p.parts.portraits)) {
    const portraits = loadPortraits(id)!;

    it(`${id}：每张图都在 public/ 下，宽高与登记的一致`, async () => {
      for (const p of portraits.photos) {
        const file = path.join(ROOT, "public", p.src);
        expect(existsSync(file), p.src).toBe(true);
        const { width, height } = await sharp(file).metadata();
        expect([width, height], p.src).toEqual([p.width, p.height]);
      }
    });

    it(`${id}：画里用的是透明底，头像是方图`, async () => {
      for (const p of [portraits.scene, portraits.window, ...Object.values(portraits.coats), ...(portraits.certificate?.coats.map((c) => c.photo) ?? [])]) {
        expect((await sharp(path.join(ROOT, "public", p.src)).metadata()).hasAlpha, p.src).toBe(true);
      }
      for (const p of portraits.faces) expect(p.width, p.src).toBe(p.height);
    });

    it(`${id}：卡片的每个毛色分组都有照片，也都拼好了照片窗口里的画`, async () => {
      const { theme } = await loadTheme(id);
      const groups = Object.keys(theme.silhouette.groups);
      expect(Object.keys(portraits.coats).sort()).toEqual([...groups].sort());
      for (const g of groups) {
        const m = await sharp(path.join(ROOT, "species", id, "assets", "card", `${g}.jpg`)).metadata();
        expect([m.width, m.height], g).toEqual([640, 600]);
      }
    });

    it(`${id}：结果页题头按毛色挑的默认照片，和分享卡挑的是同一只；送到浏览器的不带署名`, async () => {
      const coats = (await loadCoatPortraits(id))!;
      const { theme } = await loadTheme(id);
      expect(coats.feature).toBe(theme.coatFeature);
      for (const group of Object.values(theme.silhouette.groups)) {
        const values = group.match.slice(0, 1);
        const picture = matchCoat(coats.groups, values)?.picture ?? coats.fallback;
        expect(picture.src, values.join()).toBe(portraits.coats[pickCoatGroup(theme, values)].src);
        expect(picture).not.toHaveProperty("credit");
      }
    });

    it(`${id}：摄影师、原图、许可都登记在 THIRD_PARTY_NOTICES.md`, () => {
      for (const { credit } of portraits.photos) for (const text of [credit.author, credit.source]) expect(notices, text).toContain(text);
    });
  }

  it("没有登记照片的物种返回 null，画面空着那个位置", async () => {
    expect(await loadCoatPortraits("fixture-dog")).toBeNull();
    expect(loadPortraits("fixture-dog")).toBeNull();
    expect(loadPortraits("no-such-species")).toBeNull();
  });

  it("公版画与织物也登记在 THIRD_PARTY_NOTICES.md", () => {
    for (const c of ART_CREDITS) expect(notices, c.use).toContain(c.href);
  });
});
