import type { ModelAdapter } from "@/lib/contracts";
import type { ModelConfig } from "../config";
import { nullLogger, type Logger } from "../log";
import { OpenAICompatibleAdapter } from "./openai-compatible";
import { createRecorder, createReplayModel } from "./record-replay";
import { createDefaultMockModel } from "./scripted";

export { OpenAICompatibleAdapter, chatCompletionsUrl } from "./openai-compatible";
export { createRecorder, createReplayModel } from "./record-replay";
export { createDefaultMockModel, createScriptedModel } from "./scripted";
export type { ScriptedHandler, ScriptedModel, ScriptedResponse } from "./scripted";

export interface ModelAdapters {
  text: ModelAdapter;
  vision: ModelAdapter;
}

/**
 * 按配置造出文本与看图两个模型适配器。
 * live：真实调用（可选录制）；replay：回放录制；mock：脚本化假模型。
 */
export function createModelAdapters(config: ModelConfig, opts: { log?: Logger; fetch?: typeof fetch } = {}): ModelAdapters {
  const log = opts.log ?? nullLogger;
  if (config.mode === "mock") {
    const model = createDefaultMockModel();
    return { text: model, vision: model };
  }
  if (config.mode === "replay") {
    const model = createReplayModel(config.replayDir as string);
    return { text: model, vision: model };
  }
  const make = (endpoint: NonNullable<ModelConfig["text"]>): ModelAdapter => {
    const live = new OpenAICompatibleAdapter({
      endpoint,
      timeoutMs: config.timeoutMs,
      streamFirstByteMs: config.streamFirstByteMs,
      streamIdleMs: config.streamIdleMs,
      fetch: opts.fetch,
      log,
    });
    return config.recordDir ? createRecorder(live, config.recordDir) : live;
  };
  const text = make(config.text as NonNullable<ModelConfig["text"]>);
  const vision = make(config.vision as NonNullable<ModelConfig["vision"]>);
  return { text, vision };
}
