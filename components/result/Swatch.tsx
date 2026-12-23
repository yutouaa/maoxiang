/** 色样：单色是一个圆点，多色按份分块。纯装饰，颜色的名字旁边有文字 */
export default function Swatch({ colors }: { colors: string[] }) {
  const step = 100 / colors.length;
  const background = colors.length === 1 ? colors[0] : `conic-gradient(${colors.map((c, i) => `${c} ${i * step}% ${(i + 1) * step}%`).join(", ")})`;
  return <span aria-hidden="true" data-swatch="" className="inline-block size-4 shrink-0 rounded-full ring-1 ring-paper-dim/60" style={{ background }} />;
}
