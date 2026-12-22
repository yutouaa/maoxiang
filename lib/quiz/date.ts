// 落款日期的汉字写法，如「二〇二六年十二月二十二日」。
const DIGITS = "〇一二三四五六七八九";

/** 1 到 31 的汉字数：十、十一、二十、二十一、三十一。 */
function count(n: number): string {
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  const head = tens === 0 ? "" : `${tens === 1 ? "" : DIGITS[tens]}十`;
  return `${head}${ones ? DIGITS[ones] : ""}`;
}

export function chineseDate({ year, month, day }: { year: number; month: number; day: number }): string {
  return `${[...String(year)].map((d) => DIGITS[Number(d)]).join("")}年${count(month)}月${count(day)}日`;
}
