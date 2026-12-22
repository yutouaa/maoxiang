// 取某个物种的合盘数据。只在服务端用。物种没有 hepan.json 就是没有这项玩法，返回 null。
import { existsSync } from "node:fs";
import { tryGetSpeciesPack } from "@/lib/species";
import { hepanSchema } from "./schema";
import type { HepanData } from "./types";

export function loadHepan(species: string): HepanData | null {
  const pack = tryGetSpeciesPack(species);
  if (!pack || !existsSync(pack.resolve("hepan.json"))) return null;
  return pack.readJson("hepan.json", hepanSchema);
}
