import { computeChart } from "../../lib/chart";
import type { Birth, ChartJSON, Clock, PetInput } from "../../lib/contracts";

/** 测试里只关心物种与生日；其余字段（名字、性别）由 toPetInput 补齐。 */
export interface PartialInput {
  species: string;
  birth: Birth;
}

export const TEST_SPECIES = "testsp";

export function toPetInput(p: PartialInput): PetInput {
  // 故意用展开：测试「缺物种」「缺生日」之类的坏输入时，缺失的字段保持缺失
  return { schemaVersion: 1, name: "测试", sex: "unknown", ...p } as PetInput;
}

export function compute(p: PartialInput, clock: Clock): ChartJSON {
  return computeChart(toPetInput(p), clock);
}
