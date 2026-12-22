/** 账号页的展示小函数（纯函数，可单测） */

/** 「2026-12-07T…Z」→「2026 年 12 月 7 日」，按本机时区取日期（结果是几号生成的，用户按自己的日历看）；认不出原样返回 */
export function formatLocalDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

/** 验证码输入只留数字，并按位数截断（粘贴「验证码：123456」「123 456」都能用） */
export function digitsOnly(raw: string, max: number): string {
  return raw.replace(/\D/g, "").slice(0, max);
}

/**
 * 本机记着的一条结果是否值得拿去认领：编号、物种、删除凭证的形状与服务端的校验一致。
 * 认领是一批一起校验的，一条形状不对（旧版本留下的、被手改过的）会让整批 400，所以在发之前先筛掉。
 */
export function isClaimable(r: { id: unknown; species: unknown; deleteToken: unknown }): boolean {
  return (
    typeof r.id === "string" &&
    /^[A-Za-z0-9_-]{16,40}$/.test(r.id) &&
    typeof r.species === "string" &&
    /^[a-z][a-z0-9-]{1,23}$/.test(r.species) &&
    typeof r.deleteToken === "string" &&
    r.deleteToken.length >= 8 &&
    r.deleteToken.length <= 64
  );
}
