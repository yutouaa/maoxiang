import { loadTheme, silhouetteDataUri } from "@/lib/card/theme";
import { tryGetSpeciesPack } from "@/lib/species";

/**
 * 物种的背影图（data URI）：和分享卡用的是同一份 SVG，配色取 card.json 里排第一的毛色分组。
 * 物种没有分享卡主题时返回 null，画面里就没有它。只能在服务端用。
 */
export async function loadFigure(species: string): Promise<string | null> {
  if (!tryGetSpeciesPack(species)?.parts.card) return null;
  const { theme, silhouetteSvg } = await loadTheme(species);
  const [first] = Object.values(theme.silhouette.groups);
  return silhouetteDataUri(silhouetteSvg, first);
}
