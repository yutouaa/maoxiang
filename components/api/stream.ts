/**
 * 4 生成解读的事件流（契约见 docs/contracts.md 第 2 节）。单独一个文件，因为逐行校验事件要用契约里的 zod 校验器
 * （约 130 KB）：只有结果页需要它，输入页只引 ./client，不会连带加载。
 */
import { API_PATHS } from "@/lib/contracts/api-paths";
import { readEventStream, type StreamEvent } from "@/lib/contracts/events";
import { ownerHeaders, request } from "./client";
import { ApiError } from "./errors";

/**
 * 4 生成解读：异步迭代事件。HTTP 层面的错误（404、409、429）在迭代开始前抛 ApiError；
 * 流中的 error 事件原样作为事件交给调用方。流在 done 或 error 之前断开，抛 ApiError("stream_interrupted")。
 */
export async function* streamReading(species: string, id: string, signal?: AbortSignal): AsyncGenerator<StreamEvent> {
  // 不设响应头超时（传 null）：解读本身可以很久，断流由下面的「没等到 done 或 error」判断
  const res = await request(API_PATHS.reading(species, id), { method: "POST", headers: ownerHeaders(id), signal }, null);
  const body = res.body;
  if (!body) throw new ApiError("stream_interrupted", "解读中断了，请重试。", 0);
  let ended = false;
  try {
    try {
      for await (const event of readEventStream(body)) {
        if (event.type === "done" || event.type === "error") ended = true;
        yield event;
      }
    } catch (err) {
      if (signal?.aborted) throw err;
      throw new ApiError("stream_interrupted", "解读中断了，请重试。", 0);
    }
    if (!ended && !signal?.aborted) throw new ApiError("stream_interrupted", "解读中断了，请重试。", 0);
  } finally {
    // 读完、事件校验失败、调用方不再迭代，都把响应体关掉：服务端据此收到断开，停掉上游模型调用（省模型费用）
    body.cancel().catch(() => undefined);
  }
}
