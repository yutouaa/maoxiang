import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * e2e 取验证码：假短信把每条验证码追加写到这个文件（playwright.config.ts 给服务器设了 SMS_FAKE_OUTBOX）。
 * 每个用例用自己的手机号，互不干扰。
 */
export const SMS_OUTBOX = path.join(process.cwd(), ".data", "e2e-sms-outbox.jsonl");

/** 这个号码（规范形态 +86 加 11 位）最近一次收到的验证码；还没有就返回 null。 */
export function lastCodeFor(phone11: string): string | null {
  if (!existsSync(SMS_OUTBOX)) return null;
  const lines = readFileSync(SMS_OUTBOX, "utf8").split("\n").filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const row = JSON.parse(lines[i]) as { phone: string; code: string };
    if (row.phone === `+86${phone11}`) return row.code;
  }
  return null;
}

/** 发完验证码后短暂轮询（文件写入与响应几乎同时，轮询只是保险）。 */
export async function waitForCode(phone11: string, timeoutMs = 5000): Promise<string> {
  const start = Date.now();
  for (;;) {
    const code = lastCodeFor(phone11);
    if (code) return code;
    if (Date.now() - start > timeoutMs) throw new Error("没有等到验证码");
    await new Promise((r) => setTimeout(r, 50));
  }
}
