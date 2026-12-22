// 测试的插画（物种目录里的 SVG）转成 data URI。只在服务端用：页面与认定书出图共用。
import { readFileSync } from "node:fs";
import { tryGetSpeciesPack } from "@/lib/species";
import type { Quiz } from "./types";

export function artDataUri(species: string, relPath: string): string | null {
  const pack = tryGetSpeciesPack(species);
  if (!pack) return null;
  const svg = readFileSync(/*turbopackIgnore: true*/ pack.resolve(relPath));
  return `data:image/svg+xml;base64,${svg.toString("base64")}`;
}

/** 带标签那一维两端的插画，顺序与 tags 一致；题库没配就是 null。 */
export function loadQuizArt(quiz: Quiz): [string, string] | null {
  const art = quiz.axes.find((a) => a.art)?.art;
  if (!art) return null;
  const [first, second] = [artDataUri(quiz.species, art[0]), artDataUri(quiz.species, art[1])];
  return first && second ? [first, second] : null;
}
