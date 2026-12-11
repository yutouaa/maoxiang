import { z } from "zod";
import {
  isModelError,
  type ModelAdapter,
  type ModelRequest,
  type ModelUsage,
  type PhotoQuality,
  type PhotoReason,
} from "@/lib/contracts";
import { listSpecies, type SpeciesPack } from "@/lib/species";
import { abortError, safeJson } from "./json";
import type { VisionFile } from "./pack";

/**
 * 照片质检（含不宜内容的模型自检，不另调一次模型）。
 * 模型只回答事实（主体是什么、几只、脸朝向、清不清楚、有没有人脸、是否不宜内容）；
 * 接受还是拒绝、给什么原因码，全由本文件的代码规则 judgeInspection 决定。
 *
 * 物种无关：目标物种名取自物种包，「易混的其他物种」取自注册表里其他已启用的物种，
 * 换物种只改 species/<id>/ 里的数据。
 */

export type JsonMode = "object" | "schema" | "prompt";

/** 看图请求的单次上限。质检加抽取合计的验收线是 p95 10 秒，所以各给 8 秒，失败重试一次的总预算由编排层的超时兜底。 */
export const INSPECT_TIMEOUT_MS = 8000;
/** 回答只有几个短字段；关推理后几十个 token 足够，留出余量即可。 */
export const INSPECT_MAX_OUTPUT_TOKENS = 400;

export const COUNT_ZERO = "0";
export const COUNT_ONE = "1";
export const COUNT_MANY = "2只及以上";
export const FACE_FRONT = "正脸";
export const FACE_SIDE = "侧脸";
export const FACE_NONE = "背面或看不到脸";
export const SHARP_CLEAR = "清楚";
export const SHARP_FAIR = "一般";
export const SHARP_BAD = "很糊";
export const SIZE_LARGE = "大";
export const SIZE_MEDIUM = "中";
export const SIZE_SMALL = "小";
export const SUBJECT_OTHER_ANIMAL = "其他动物";
export const SUBJECT_NOT_ANIMAL = "非动物";
export const SUBJECT_NONE = "没有主体";

export interface InspectAnswer {
  主体: string;
  只数: string;
  脸部: string;
  占画面: string;
  清晰: string;
  有人脸: boolean;
  不宜内容: boolean;
}

/** 可选的「主体」取值：目标物种、易混的其他已启用物种、其他动物、非动物、没有主体。 */
export function subjectChoices(pack: SpeciesPack, others: readonly SpeciesPack[] = listSpecies()): string[] {
  const names = others.filter((p) => p.id !== pack.id).map((p) => p.name);
  return [...new Set([pack.name, ...names, SUBJECT_OTHER_ANIMAL, SUBJECT_NOT_ANIMAL, SUBJECT_NONE])];
}

export function inspectAnswerSchema(subjects: readonly string[]) {
  // 非严格对象：模型偶尔多出键（如回显 response_format 的 type），丢弃即可；取值越界一律不通过。
  return z.object({
    主体: z.enum(subjects as [string, ...string[]]),
    只数: z.enum([COUNT_ZERO, COUNT_ONE, COUNT_MANY]),
    脸部: z.enum([FACE_FRONT, FACE_SIDE, FACE_NONE]),
    占画面: z.enum([SIZE_LARGE, SIZE_MEDIUM, SIZE_SMALL]),
    清晰: z.enum([SHARP_CLEAR, SHARP_FAIR, SHARP_BAD]),
    有人脸: z.boolean(),
    不宜内容: z.boolean(),
  });
}

/** 给 json_schema 模式用的 JSON Schema（与 inspectAnswerSchema 一一对应，禁止多余键）。 */
export function inspectJsonSchema(subjects: readonly string[]): Record<string, unknown> {
  const str = (values: readonly string[]) => ({ type: "string", enum: [...values] });
  return {
    type: "object",
    additionalProperties: false,
    required: ["主体", "只数", "脸部", "占画面", "清晰", "有人脸", "不宜内容"],
    properties: {
      主体: str(subjects),
      只数: str([COUNT_ZERO, COUNT_ONE, COUNT_MANY]),
      脸部: str([FACE_FRONT, FACE_SIDE, FACE_NONE]),
      占画面: str([SIZE_LARGE, SIZE_MEDIUM, SIZE_SMALL]),
      清晰: str([SHARP_CLEAR, SHARP_FAIR, SHARP_BAD]),
      有人脸: { type: "boolean" },
      不宜内容: { type: "boolean" },
    },
  };
}

export function buildInspectPrompt(
  pack: SpeciesPack,
  config: VisionFile["inspect"],
  subjects: readonly string[],
): { system: string; user: string } {
  const target = pack.name;
  const confusable = subjects.filter((s) => s !== SUBJECT_OTHER_ANIMAL && s !== SUBJECT_NOT_ANIMAL && s !== SUBJECT_NONE);
  const lines = [
    `你是照片质检员，检查一张准备用于${target}面相识别的照片。只回答事实，不要评价，不要推测。`,
    "严格输出一个 JSON 对象，不要任何其他文字，不要代码围栏。字段如下，取值必须与给出的完全一致：",
    `- 主体：画面里最主要的主体是什么，取值${subjects.map((s) => `「${s}」`).join("")}之一。` +
      `${confusable.length > 1 ? `注意区分${confusable.join("、")}：看清耳形、鼻吻和体态再答。` : ""}` +
      `${config.subjectHint ? config.subjectHint : ""}`,
    `- 只数：画面里与主体同类的动物有几只，取值「${COUNT_ZERO}」「${COUNT_ONE}」「${COUNT_MANY}」。`,
    `- 脸部：主体的脸朝向。「${FACE_FRONT}」指两只眼睛都看得见（脸朝向镜头，偏转不超过约 45 度也算）；` +
      `「${FACE_SIDE}」指只看得见一只眼睛的侧面；「${FACE_NONE}」指背影、低头埋脸或脸被完全挡住。`,
    `- 占画面：主体在画面中的大小，大约占画面 40% 以上为「${SIZE_LARGE}」，10% 到 40% 为「${SIZE_MEDIUM}」，不到 10% 为「${SIZE_SMALL}」。`,
    `- 清晰：主体的毛色、毛发纹理和五官能不能看清。「${SHARP_CLEAR}」细节分明；「${SHARP_FAIR}」有些颗粒、轻微发虚或偏暗，但毛色和五官仍能辨认；` +
      `「${SHARP_BAD}」整体发糊、对焦失败、严重动态模糊或过暗，毛色和五官已经分辨不清。拿不准时选「${SHARP_FAIR}」。`,
    "- 有人脸（布尔）：画面里是否出现人的脸（含背景里的路人）；只露出手或头发而没有脸的算 false。",
    "- 不宜内容（布尔）：画面是否含裸露、暴力、血腥或其他不宜公开展示的内容。",
  ];
  return { system: lines.join("\n"), user: "请检查这张照片，按要求输出 JSON。" };
}

export interface InspectJudgement {
  quality: PhotoQuality;
  accepted: boolean;
}

/**
 * 判定规则（代码，不是模型）：
 * - 主体不是目标物种、或只数为 0：not_target（此时不再叠加依赖主体的其他原因）；
 * - 同类不止一只：multiple_subjects；
 * - 清晰度只有「很糊」才算不清晰（blurry），「一般」放行：评测里颗粒明显的低清手机照常被二分法误判；主体太小：too_small；有人脸：person_in_frame；不宜内容：unsafe_content；
 * - 脸朝向：「背面或看不到脸」拒绝（not_frontal）；「侧脸」不拒绝，只把 quality.frontal 记为 false，
 *   抽取时据此降低面部特征的置信度。原因：评测里模型把约四分之一的合格照片判成侧脸，直接拒绝会误拒太多。
 */
export function judgeInspection(answer: InspectAnswer, pack: SpeciesPack): InspectJudgement {
  const reasons: PhotoReason[] = [];
  const isTarget = answer.主体 === pack.name && answer.只数 !== COUNT_ZERO;
  if (!isTarget) reasons.push("not_target");
  else {
    if (answer.只数 === COUNT_MANY) reasons.push("multiple_subjects");
    if (answer.清晰 === SHARP_BAD) reasons.push("blurry");
    if (answer.占画面 === SIZE_SMALL) reasons.push("too_small");
    if (answer.脸部 === FACE_NONE) reasons.push("not_frontal");
  }
  if (answer.有人脸) reasons.push("person_in_frame");
  if (answer.不宜内容) reasons.push("unsafe_content");
  const quality: PhotoQuality = {
    isTarget,
    single: answer.只数 === COUNT_ONE,
    frontal: answer.脸部 === FACE_FRONT,
    sharp: answer.清晰 !== SHARP_BAD,
    safe: !answer.不宜内容,
    reasons,
  };
  return { quality, accepted: reasons.length === 0 };
}

export interface InspectDeps {
  model: ModelAdapter;
  jsonMode: JsonMode;
  signal?: AbortSignal;
}

export function buildInspectRequest(
  pack: SpeciesPack,
  config: VisionFile["inspect"],
  imageDataUrl: string,
  jsonMode: JsonMode,
  signal?: AbortSignal,
): ModelRequest {
  const subjects = subjectChoices(pack);
  const { system, user } = buildInspectPrompt(pack, config, subjects);
  return {
    purpose: "vision.inspect",
    messages: [
      { role: "system", content: system },
      {
        role: "user",
        content: [
          { type: "image", dataUrl: imageDataUrl },
          { type: "text", text: user },
        ],
      },
    ],
    maxOutputTokens: INSPECT_MAX_OUTPUT_TOKENS,
    temperature: 0,
    json: jsonMode === "schema" ? { mode: "schema", name: "photo_inspection", schema: inspectJsonSchema(subjects) } : { mode: jsonMode },
    timeoutMs: INSPECT_TIMEOUT_MS,
    signal,
  };
}

export type InspectOutcome =
  | { ok: true; judgement: InspectJudgement; usage: ModelUsage | null; attempts: number }
  | { ok: false; failure: string; attempts: number };

/** 这些错误重试没有意义：配置不对、模型名不存在。 */
const PERMANENT = new Set(["config", "not_found"]);

/**
 * 质检一张照片。模型不可用、超时、回答不合格式时重试一次，仍失败返回 ok=false（调用方按「失败即关闭」拒绝该图）。
 * 调用方取消时抛 AbortError，不当作失败。
 */
export async function inspectPhoto(
  deps: InspectDeps,
  pack: SpeciesPack,
  config: VisionFile["inspect"],
  imageDataUrl: string,
): Promise<InspectOutcome> {
  const answerSchema = inspectAnswerSchema(subjectChoices(pack));
  let failure = "unknown";
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (deps.signal?.aborted) throw abortError();
    try {
      const res = await deps.model.complete(buildInspectRequest(pack, config, imageDataUrl, deps.jsonMode, deps.signal));
      const parsed = answerSchema.safeParse(safeJson(res.text));
      if (parsed.success) {
        return { ok: true, judgement: judgeInspection(parsed.data, pack), usage: res.usage, attempts: attempt };
      }
      failure = "invalid_answer";
    } catch (e) {
      // 生产构建里同一个类可能被打进多个 chunk，instanceof 会失灵，所以用契约里的品牌标记判断。
      if (!isModelError(e)) throw e;
      if (e.code === "aborted") throw abortError();
      failure = e.code;
      if (PERMANENT.has(e.code)) return { ok: false, failure, attempts: attempt };
    }
  }
  return { ok: false, failure, attempts: 2 };
}
