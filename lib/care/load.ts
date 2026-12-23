// 取某个物种的相处小建议。只在服务端用。物种没有 care.json 就没有这一块，返回 null。
import { existsSync } from "node:fs";
import { tryGetSpeciesPack } from "@/lib/species";
import { careSchema } from "./schema";
import type { CareData } from "./types";

export function loadCare(species: string): CareData | null {
  const pack = tryGetSpeciesPack(species);
  if (!pack || !existsSync(pack.resolve("care.json"))) return null;
  return pack.readJson("care.json", careSchema);
}
