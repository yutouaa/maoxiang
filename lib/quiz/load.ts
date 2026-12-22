// 取某个物种的题库。只在服务端用。物种没有 quiz.json 就是没有这项玩法，返回 null。
import { existsSync } from "node:fs";
import { tryGetSpeciesPack } from "@/lib/species";
import { quizSchema } from "./schema";
import type { Quiz } from "./types";

export function loadQuiz(species: string): Quiz | null {
  const pack = tryGetSpeciesPack(species);
  if (!pack || !existsSync(pack.resolve("quiz.json"))) return null;
  return pack.readJson("quiz.json", quizSchema);
}
