import { isModelError, type ModelRequest } from "@/lib/contracts";
import type { ScriptedHandler, ScriptedResponse } from "@/lib/platform/model";
import { buildExtractSpec, loadVisionFile, type ExtractSpec } from "@/lib/vision";
import { getSpeciesPack } from "@/lib/species";

/** 一张真实的 1×1 PNG（质检前要解码再编码，假字节过不去）。 */
export const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
export const photo = { bytes: PNG, mimeType: "image/png" };

export function catSpec(): ExtractSpec {
  const pack = getSpeciesPack("cat");
  return buildExtractSpec(pack, loadVisionFile(pack)!.extract!)!;
}

type Value = string | string[];

/** 每个特征都答第一个取值（多选的给数组）、拿不准为空；overrides 里的特征换成指定的值（undefined 表示不答）；unsure 写进「拿不准」。 */
export function extractAnswer(spec: ExtractSpec, overrides: Record<string, Value | undefined> = {}, unsure: string[] = []): Record<string, Value> {
  const out: Record<string, Value> = {};
  for (const f of spec.fields) {
    const first = f.atoms[0].id;
    out[f.feature] = f.many ? [first] : first;
  }
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  out["拿不准"] = unsure;
  return out;
}

/** 按请求用途分流：质检请求回 inspect 文本，抽取请求回 extract（对象会被序列化，字符串与错误原样返回）。 */
export function route(inspect: string, extract: unknown | ((req: ModelRequest) => unknown)): ScriptedHandler {
  return (req) => {
    if (req.purpose !== "vision.extract") return inspect;
    const v = typeof extract === "function" ? (extract as (r: ModelRequest) => unknown)(req) : extract;
    return typeof v === "string" || isModelError(v) ? (v as ScriptedResponse) : JSON.stringify(v);
  };
}
