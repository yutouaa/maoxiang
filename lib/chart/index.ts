import type { ChartEngine } from "../contracts";
import { computeChart } from "./chart";
import { computeFlow } from "./flow";

export { computeChart } from "./chart";
export { computeFlow, type FlowBasis } from "./flow";
export { ChartInputError, type ChartInputErrorCode, isChartInputError } from "./errors";
export { ENGINE_NAME, ENGINE_VERSION, MASKED_KEYS, MIN_YEAR } from "./tables";

/** 契约里的 ChartEngine。无状态，T1 的编排层按需创建。 */
export function createChartEngine(): ChartEngine {
  return { computeChart, computeFlow };
}
