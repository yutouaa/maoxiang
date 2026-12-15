/**
 * 手机号：目前只收中国大陆手机号（11 位，1 开头、第二位 3 到 9）。
 * 库里存规范形态 +86 加 11 位（以后加别的国家不用改库）；展示一律打码。
 * 号码只用来登录与发验证码，不进日志（日志里只出现打码形态）。
 */
const CN_MOBILE = /^(?:\+?86)?(1[3-9]\d{9})$/;

/** 取规范形态；格式不对返回 null。接受空格、短横线，以及 +86、86 前缀。 */
export function normalizePhone(raw: string): string | null {
  if (typeof raw !== "string" || raw.length > 32) return null;
  const m = CN_MOBILE.exec(raw.replace(/[\s-]/g, ""));
  return m ? `+86${m[1]}` : null;
}

/** 138****8000。传入规范形态或 11 位号码都行；认不出就整体打码。 */
export function maskPhone(phone: string): string {
  const m = /(1[3-9]\d)\d{4}(\d{4})$/.exec(phone);
  return m ? `${m[1]}****${m[2]}` : "***";
}
