// 画面里默认的那几张真实照片：species/<id>/portraits.json 登记，图在 public/ 下。只在服务端用。
import { z } from "zod";
import { schemaVersionSchema } from "@/lib/contracts";
import { tryGetSpeciesPack } from "@/lib/species";
import { loadTheme } from "@/lib/card/theme";

const photoSchema = z.strictObject({
  /** 站内地址。用在画里的是透明底、裁到主体外框的图，按底边对齐摆放 */
  src: z.string().startsWith("/"),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  /** 主体被原图的哪一侧切断：摆的时候要让这一侧贴着画框，免得露出直边 */
  edge: z.enum(["left", "right"]).optional(),
  credit: z.strictObject({
    author: z.string().min(1),
    /** 原图页面 */
    source: z.url(),
    license: z.string().min(1),
    licenseUrl: z.url(),
    /** 对原图做了什么改动（CC BY 要求写明） */
    changes: z.string().min(1),
  }),
});
export type Portrait = z.infer<typeof photoSchema>;

const fileSchema = z
  .strictObject({
    schemaVersion: schemaVersionSchema,
    /** 坐在画卷里的那一位 */
    scene: z.string(),
    /** 圆窗里、深色块上的那一位：毛色要浅，压得住底色 */
    window: z.string(),
    /** 圆头像，方图 */
    faces: z.array(z.string()),
    /** 按毛色分组选图，键与 card.json 的 silhouette.groups 相同 */
    coats: z.record(z.string(), z.string()),
    /** 认定书上站在花卷前的猫：按花色挑，和画里那几张分开（这里要头和胸口占得满） */
    certificate: z
      .strictObject({
        default: z.string(),
        coats: z.array(z.strictObject({ group: z.string().min(1), label: z.string().min(1), photo: z.string() })).min(1),
      })
      .optional(),
    photos: z.record(z.string(), photoSchema),
  })
  .superRefine((f, ctx) => {
    if (f.certificate && !f.certificate.coats.some((c) => c.group === f.certificate?.default)) ctx.addIssue({ code: "custom", path: ["certificate", "default"], message: "缺省花色不在清单里" });
    for (const id of [f.scene, f.window, ...f.faces, ...Object.values(f.coats), ...(f.certificate?.coats.map((c) => c.photo) ?? [])]) {
      if (!(id in f.photos)) ctx.addIssue({ code: "custom", path: ["photos"], message: `没有登记照片「${id}」` });
    }
  });

export interface Portraits {
  scene: Portrait;
  window: Portrait;
  faces: Portrait[];
  coats: Record<string, Portrait>;
  certificate: { default: string; coats: { group: string; label: string; photo: Portrait }[] } | null;
  /** 用到的全部照片，署名页逐张列出 */
  photos: Portrait[];
}

/** 物种没有登记照片时返回 null，画面里就空着那个位置。 */
export function loadPortraits(species: string): Portraits | null {
  const pack = tryGetSpeciesPack(species);
  if (!pack?.parts.portraits) return null;
  const f = pack.readJson("portraits.json", fileSchema);
  return {
    scene: f.photos[f.scene],
    window: f.photos[f.window],
    faces: f.faces.map((id) => f.photos[id]),
    coats: Object.fromEntries(Object.entries(f.coats).map(([group, id]) => [group, f.photos[id]])),
    certificate: f.certificate ? { default: f.certificate.default, coats: f.certificate.coats.map((c) => ({ group: c.group, label: c.label, photo: f.photos[c.photo] })) } : null,
    photos: Object.values(f.photos),
  };
}

export type Picture = Pick<Portrait, "src" | "width" | "height" | "edge">;

/** 送到浏览器的只有画面要用的几项，署名留在服务端 */
export const toPicture = ({ src, width, height, edge }: Portrait): Picture => ({ src, width, height, ...(edge && { edge }) });

/** 结果页按毛色选默认照片用的表：特征名、各分组的关键字和照片，都不中时用 fallback */
export interface CoatPortraits {
  feature: string;
  groups: { match: string[]; picture: Picture }[];
  fallback: Picture;
}

export async function loadCoatPortraits(species: string): Promise<CoatPortraits | null> {
  const portraits = loadPortraits(species);
  if (!portraits) return null;
  const { coatFeature, silhouette } = (await loadTheme(species)).theme;
  const picture = (group: string) => toPicture(portraits.coats[group] ?? portraits.window);
  return {
    feature: coatFeature,
    groups: Object.entries(silhouette.groups).map(([group, { match }]) => ({ match, picture: picture(group) })),
    fallback: picture(silhouette.defaultGroup),
  };
}
