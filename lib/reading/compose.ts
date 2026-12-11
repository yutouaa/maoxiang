import { buildSectionMaterial, buildWhitelist, type FacesContext, type SectionMaterial } from "./facts";
import type { PhraseLibrary } from "./phrases";
import { renderSystemPrompt, renderTemplate, type PromptSet } from "./prompts";
import type { ChatMessage, ReadingInputs, ReadingSectionKey, Whitelist } from "./types";

export interface ReadingPlan {
  /** 要写的节，按展示顺序。没有任何识别到的特征时没有「面相」一节。 */
  sections: ReadingSectionKey[];
  whitelist: Whitelist;
}

export interface SectionPrompt {
  key: ReadingSectionKey;
  title: string;
  messages: ChatMessage[];
  /** 本节目标字数，用来估输出预算。 */
  chars: number;
  material: SectionMaterial;
}

export interface ComposeDeps {
  prompts: PromptSet;
  phrases: PhraseLibrary;
  /** 特征词表与最低置信度；没有时「面相」一节不写。 */
  faces: FacesContext | null;
}

/** 决定写哪几节，并算出全篇共用的名词白名单。 */
export function planReading(inputs: ReadingInputs, deps: ComposeDeps): ReadingPlan {
  const whitelist = buildWhitelist(inputs, deps.phrases, deps.faces);
  const hasFaces = deps.faces !== null && whitelist.featureTerms.size > 0;
  const sections: ReadingSectionKey[] = ["overview"];
  if (hasFaces) sections.push("face");
  sections.push("year", "month");
  return { sections, whitelist };
}

/** 组一节的提示词：系统提示 + 该节任务与材料。 */
export function composeSection(
  key: ReadingSectionKey,
  inputs: ReadingInputs,
  plan: ReadingPlan,
  deps: ComposeDeps,
): SectionPrompt {
  const { prompts } = deps;
  const spec = prompts.sections[key];
  const material = buildSectionMaterial(key, inputs, deps.phrases, plan.whitelist, deps.faces, {
    sex: prompts.terms.sex,
    animal: prompts.terms.animal,
  });
  const task = renderTemplate(spec.task, {
    name: inputs.pet.name,
    paragraphs: spec.paragraphs,
    chars: spec.chars,
  });
  return {
    key,
    title: spec.title,
    chars: spec.chars,
    material,
    messages: [
      { role: "system", content: renderSystemPrompt(prompts, inputs.tone ?? "classical") },
      { role: "user", content: `${task}\n\n${material.text}` },
    ],
  };
}
