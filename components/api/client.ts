/**
 * 前端到编排接口的调用（任务书附录 A、B，与 T1 对齐的 6 个接口）。页面只通过这里发请求，
 * 请求只发往本域名。契约类型落地后换成 lib/contracts 的导出，函数签名不变。
 */
import type { PetInputPayload } from "../input/validate";
import { asApiError, readApiError } from "./errors";

export interface CreatedReading {
  id: string;
  deleteToken: string;
  expiresAt: string;
  /** ChartJSON，T2-3 起按契约类型使用 */
  chart: unknown;
}

const base = (species: string) => `/api/${encodeURIComponent(species)}/readings`;

async function request(input: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(input, init);
  } catch (err) {
    throw asApiError(err);
  }
  if (!res.ok) throw await readApiError(res);
  return res;
}

/** 创建草稿并排盘 */
export async function createReading(input: PetInputPayload, signal?: AbortSignal): Promise<CreatedReading> {
  const res = await request(base(input.species), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal,
  });
  return (await res.json()) as CreatedReading;
}
