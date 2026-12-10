// 狗桩的另一半断言（验收 2）：改真正的狗物种包（species/dog/）的 PR，不得同时改 lib/、app/、components/。
// 加一个物种只补数据和配置，不改主流程。
export const ISOLATED_SPECIES = ["dog"];
export const CODE_DIRS = ["lib/", "app/", "components/"];

/** changedFiles：相对仓库根、用 / 分隔的路径。返回违规描述。 */
export function checkSpeciesIsolation(changedFiles, isolated = ISOLATED_SPECIES) {
  const touchesPack = changedFiles.filter((f) => isolated.some((s) => f.startsWith(`species/${s}/`)));
  if (touchesPack.length === 0) return [];
  const touchesCode = changedFiles.filter((f) => CODE_DIRS.some((d) => f.startsWith(d)));
  return touchesCode.map((f) => `${f}：本 PR 改了 ${touchesPack[0].split("/").slice(0, 2).join("/")}，同时不得改业务代码`);
}
