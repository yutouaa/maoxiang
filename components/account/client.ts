/**
 * 账号页到账号接口的调用（路径与类型见 lib/auth/api-paths，契约见 docs/auth.md）。
 * 与 components/api/client.ts 同一个规矩：只发往本域名，不依赖 zod，响应体在边界处不再二次校验；
 * 错误统一是带中文 message 的 ApiError（限流时带 retryAfterSec）。
 */
import {
  AUTH_PATHS,
  type ClaimItem,
  type ClaimResponse,
  type ClaimResultItem,
  type ReadingListResponse,
  type ReadingSummary,
  type SendCodeResponse,
  type SessionResponse,
  type VerifyResponse,
} from "@/lib/auth/api-paths";
import { request } from "../api/client";
import { askingCredits, forgetBalance, type Credits } from "../credits/store";

const post = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** 当前登录状态。余额跟着一起回来，顺手记下，页头右上角就跟着变 */
export async function getSession(signal?: AbortSignal): Promise<SessionResponse> {
  const answered = askingCredits();
  let credits: Credits | undefined;
  try {
    const res = await request(AUTH_PATHS.session, { signal, cache: "no-store" });
    const session = (await res.json()) as SessionResponse;
    credits = session.credits;
    return session;
  } finally {
    answered(credits);
  }
}

export async function sendCode(phone: string, signal?: AbortSignal): Promise<SendCodeResponse> {
  const res = await request(AUTH_PATHS.sendCode, { ...post({ phone }), signal });
  return (await res.json()) as SendCodeResponse;
}

export async function verifyCode(phone: string, code: string, signal?: AbortSignal): Promise<VerifyResponse> {
  const res = await request(AUTH_PATHS.verify, { ...post({ phone, code }), signal });
  return (await res.json()) as VerifyResponse;
}

export async function signOut(): Promise<void> {
  await request(AUTH_PATHS.signOut, post({}));
  forgetBalance();
}

export async function deleteAccount(): Promise<void> {
  await request(AUTH_PATHS.deleteAccount, post({ confirm: true }));
  forgetBalance();
}

export async function listMine(signal?: AbortSignal): Promise<ReadingSummary[]> {
  const res = await request(AUTH_PATHS.readings, { signal, cache: "no-store" });
  return ((await res.json()) as ReadingListResponse).items;
}

export async function claimLocal(items: ClaimItem[]): Promise<ClaimResultItem[]> {
  const res = await request(AUTH_PATHS.claim, post({ items }));
  return ((await res.json()) as ClaimResponse).results;
}

export async function deleteMine(species: string, id: string): Promise<void> {
  await request(AUTH_PATHS.deleteReading(species, id), { method: "DELETE" });
}
