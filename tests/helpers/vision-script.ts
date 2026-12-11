import type { ModelRequest } from "@/lib/contracts";
import { getSpeciesPack } from "@/lib/species";
import type { ScriptedHandler, ScriptedResponse } from "@/lib/platform/model/scripted";

/** 看图质检的合格回答：与 lib/vision/inspect.ts 的提示约定一致（取值见该文件的常量）。 */
export const INSPECT_OK = { 主体: "猫", 只数: "1", 脸部: "正脸", 占画面: "大", 清晰: "清楚", 有人脸: false, 不宜内容: false };

interface SpecFeature {
  id: string;
  photo_observable: string;
  cardinality: "one" | "many";
  atoms: { id: string; extract: boolean }[];
}

/**
 * 特征抽取的合格回答：照片看得出（photo_observable 为「是」）的特征各取第一个可抽取的原子取值，其余不答；
 * 取值来自物种包的 features.json，所以换物种不用改。
 */
export function extractAnswer(species: string): Record<string, unknown> {
  const spec = getSpeciesPack(species).readJson<{ features: SpecFeature[] }>("features.json").features;
  const answer: Record<string, unknown> = {};
  for (const f of spec) {
    const atom = f.photo_observable === "是" ? f.atoms.find((a) => a.extract) : undefined;
    if (atom) answer[f.id] = f.cardinality === "many" ? [atom.id] : atom.id;
  }
  answer["拿不准"] = [];
  return answer;
}

/**
 * 脚本化看图模型的处理函数：按请求用途分别回答质检（vision.inspect）与抽取（vision.extract）。
 * inspect 可以换成别的回答或函数（模拟判成别的动物、模型故障）。
 */
export function visionHandler(
  species = "cat",
  opts: { inspect?: Record<string, unknown> | ((req: ModelRequest) => ScriptedResponse); extract?: Record<string, unknown> | ((req: ModelRequest) => ScriptedResponse) } = {},
): ScriptedHandler {
  const pick = (v: Record<string, unknown> | ((req: ModelRequest) => ScriptedResponse) | undefined, fallback: Record<string, unknown>, req: ModelRequest): ScriptedResponse => {
    const x = v ?? fallback;
    return typeof x === "function" ? x(req) : JSON.stringify(x);
  };
  return (req) => (req.purpose === "vision.extract" ? pick(opts.extract, extractAnswer(species), req) : pick(opts.inspect, INSPECT_OK, req));
}
