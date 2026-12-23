import { TOP_UP } from "@/lib/credits/rules";

/** 充值还没接：接上支付后，这两句换成充值入口。弹框里只有前一句，价钱只在账号页说 */
export const TOP_UP_CLOSED = "充值还没开放。";
export const TOP_UP_NOTE = `${TOP_UP.yuan} 元可得 ${TOP_UP.points} 点，${TOP_UP_CLOSED}`;
