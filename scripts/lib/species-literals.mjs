// 物种字面量守卫（总则 5、验收 2）：业务代码不写「猫、狗、cat、dog」，一律走 getSpeciesPack。
// 用 TypeScript 的语法树扫描：注释不查，只查标识符、字符串、模板文本、JSX 文本、正则。
// 按「标识符单词」匹配而不是子串：
//   catch、concat、category、dogma 不会误伤；cat、catId、isCat、cat_id、CAT_ID、"cat"、猫、狗 会命中。
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

/** 受守卫的目录（相对仓库根）。species/、tests/、e2e/、fixtures/、scripts/ 与文案文件不在其内。 */
export const GUARDED_DIRS = ["lib", "app", "components"];

const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const SKIP_FILE = /(\.test\.|\.spec\.|\.d\.ts$)/;

const PATTERNS = [
  { re: /[猫狗]/u, why: "汉字「猫」「狗」" },
  { re: /(?<![A-Za-z])(?:cat|dog)(?![a-z])/, why: "小写 cat 或 dog 单词" },
  { re: /(?:Cat|Dog)(?![a-z])/, why: "驼峰里的 Cat 或 Dog" },
  { re: /(?<![A-Z])(?:CAT|DOG)(?![A-Z])/, why: "全大写 CAT 或 DOG" },
];

/** 返回 [{ line, column, text, why }]。 */
export function scanSource(sourceText, fileName = "x.ts") {
  const kind = fileName.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true, kind);
  const found = [];

  const check = (node, text) => {
    for (const { re, why } of PATTERNS) {
      if (re.test(text)) {
        const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
        found.push({ line: line + 1, column: character + 1, text, why });
        return;
      }
    }
  };

  const visit = (node) => {
    switch (node.kind) {
      case ts.SyntaxKind.Identifier:
      case ts.SyntaxKind.PrivateIdentifier:
        check(node, node.text ?? node.escapedText);
        break;
      case ts.SyntaxKind.StringLiteral:
      case ts.SyntaxKind.NoSubstitutionTemplateLiteral:
      case ts.SyntaxKind.TemplateHead:
      case ts.SyntaxKind.TemplateMiddle:
      case ts.SyntaxKind.TemplateTail:
      case ts.SyntaxKind.JsxText:
      case ts.SyntaxKind.RegularExpressionLiteral:
        check(node, node.text);
        break;
      default:
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function* walk(dir) {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (name === "node_modules" || name === ".next") continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else if (CODE_FILE.test(name) && !SKIP_FILE.test(name)) yield full;
  }
}

/** 扫描整个仓库，返回问题列表 [{ file, line, column, text, why }]。 */
export function findSpeciesLiteralProblems(root = process.cwd(), dirs = GUARDED_DIRS) {
  const problems = [];
  for (const d of dirs) {
    for (const file of walk(path.join(root, d))) {
      const rel = path.relative(root, file).split(path.sep).join("/");
      for (const hit of scanSource(readFileSync(file, "utf8"), file)) problems.push({ file: rel, ...hit });
    }
  }
  return problems;
}
