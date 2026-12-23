import type { DegradeReason, LoreResult, ReadingJSON, SectionKey, StreamEvent } from "@/lib/contracts";

/**
 * 解读事件流的前端状态机（契约第 3 节的文法：lore → (delta|reset)* → [degraded] → reading → done，或 error）。
 * 纯函数，没有 React，可单测；ResultView 用 useReducer 套它。
 */
export interface StreamState {
  /** idle 还没开始；streaming 进行中；done 已结束；error 以 error 事件或连接问题结束 */
  phase: "idle" | "streaming" | "done" | "error";
  /** 流式展示用的各节文本（已替换引文占位符）。reading 到达后以 reading 为准，这里不再用 */
  deltas: Partial<Record<SectionKey, string>>;
  /** 最近一次收到 delta 的节，用来在那里画光标 */
  activeKey: SectionKey | null;
  degraded: DegradeReason | null;
  reading: ReadingJSON | null;
  lore: LoreResult | null;
  error: { code: string; message: string } | null;
  shareUrl: string | null;
}

export const INITIAL_STREAM: StreamState = {
  phase: "idle",
  deltas: {},
  activeKey: null,
  degraded: null,
  reading: null,
  lore: null,
  error: null,
  shareUrl: null,
};

export type StreamAction = StreamEvent | { type: "start" } | { type: "cancel" } | { type: "fail"; code: string; message: string } | { type: "restore"; reading: ReadingJSON };

export function reduceStream(state: StreamState, action: StreamAction): StreamState {
  switch (action.type) {
    case "start":
      return { ...INITIAL_STREAM, phase: "streaming" };
    case "cancel":
      // 还没开始写就退回来了（点数不够）：回到没点过的样子
      return INITIAL_STREAM;
    case "restore":
      // 刷新后从记录恢复：解读已经完成，直接是最终版
      return { ...INITIAL_STREAM, phase: "done", reading: action.reading, degraded: action.reading.degradedReason };
    case "fail":
      return { ...state, phase: "error", error: { code: action.code, message: action.message } };
    case "lore":
      return { ...state, lore: action.data };
    case "delta": {
      const { sectionKey, text } = action.data;
      return { ...state, deltas: { ...state.deltas, [sectionKey]: (state.deltas[sectionKey] ?? "") + text }, activeKey: sectionKey };
    }
    case "reset":
      return { ...state, deltas: {}, activeKey: null };
    case "degraded":
      // 已收到的 delta 全部作废，以随后的 reading（规则版）为准
      return { ...state, degraded: action.data.reason, deltas: {}, activeKey: null };
    case "reading":
      return { ...state, reading: action.data, degraded: action.data.degradedReason, deltas: {}, activeKey: null };
    case "error":
      return { ...state, phase: "error", error: action.data };
    case "done":
      return { ...state, phase: "done", shareUrl: action.data.shareUrl };
  }
}

/** useReducer 的惰性初始化：记录里已有解读就直接是最终版（等同于一次 restore），没有就是 idle。省掉挂载后再 dispatch 一次 */
export function initStream(reading: ReadingJSON | null): StreamState {
  return reading ? reduceStream(INITIAL_STREAM, { type: "restore", reading }) : INITIAL_STREAM;
}

/** 流式展示的节顺序与契约一致 */
export const SECTION_ORDER: readonly SectionKey[] = ["overview", "face", "year", "month"];
