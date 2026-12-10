import { GUARDED_DIRS, findSpeciesLiteralProblems } from "./lib/species-literals.mjs";

const problems = findSpeciesLiteralProblems();
if (problems.length > 0) {
  console.error(`物种字面量守卫失败：${GUARDED_DIRS.join("、")} 下不得出现物种字面量，请改用 getSpeciesPack 与物种包数据。`);
  for (const p of problems) console.error(`  - ${p.file}:${p.line}:${p.column}  ${JSON.stringify(p.text)}（${p.why}）`);
  process.exit(1);
}
console.log(`物种字面量守卫通过（${GUARDED_DIRS.join("、")}）`);
