import Link from "next/link";
import { READING_COST, SIGNUP_GRANT, TOP_UP } from "@/lib/credits/rules";
import Notice from "../ui/Notice";
import type { Credits } from "./useCredits";

/** 充值还没接：接上支付后，这一句换成充值入口（全站只有这一处）。 */
export const TOP_UP_NOTE = `${TOP_UP.yuan} 元可得 ${TOP_UP.points} 点，充值还没开放，请再等等。`;

/** 登录了、开着点数、但不够一次解读 */
export function isShort(credits: Credits): credits is { balance: number; pending: boolean } {
  return !!credits && credits.balance !== null && credits.balance < READING_COST;
}

/** 点数不够时的提示条：起盘页放在表单里，结果页放在解读卡里 */
export function CreditShortage({ balance, className }: { balance: number; className?: string }) {
  return (
    <Notice tone="warn" title="点数不够了" className={className}>
      解读一次用 {READING_COST} 点，你还有 {balance} 点。{TOP_UP_NOTE}
      <Link href="/account" className="flex min-h-11 w-fit items-center text-gold underline underline-offset-4">
        看点数明细
      </Link>
    </Notice>
  );
}

/** 按钮旁的一句话：这次要用多少、手上有多少。没开点数、或不够（另有提示条）时不出现 */
export default function CreditHint({ credits, className }: { credits: Credits; className?: string }) {
  if (!credits || isShort(credits)) return null;
  return (
    <p className={className} data-testid="credit-hint">
      {credits.balance === null
        ? `解读一次用 ${READING_COST} 点，第一次登录送 ${SIGNUP_GRANT} 点。`
        : `解读一次用 ${READING_COST} 点，你有 ${credits.balance} 点。没写成会自动退回。`}
    </p>
  );
}
