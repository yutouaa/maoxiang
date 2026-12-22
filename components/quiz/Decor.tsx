// 测试页的纯装饰件：爪印进度、四角金角、底部远山。都不进读屏。
import { mountainStrip } from "@/lib/card/scenery";

const CORNER = "M0 0H36V3H3V36H0ZM6 6H27V9H9V27H6ZM12 12H21V21H18V15H15V18H12Z";
const MOUNTAINS = `data:image/svg+xml,${encodeURIComponent(mountainStrip())}`;

export function Corners() {
  return (
    <>
      {[0, 1, 2, 3].map((i) => (
        <svg key={i} aria-hidden="true" className="quiz-corner" viewBox="0 0 36 36">
          <path d={CORNER} />
        </svg>
      ))}
    </>
  );
}

export function Mountains() {
  // eslint-disable-next-line @next/next/no-img-element -- 内联 SVG，不走图片优化
  return <img src={MOUNTAINS} alt="" width={960} height={240} className="quiz-mountains object-cover object-bottom" />;
}

/** 答题进度：每题一枚爪印。题号另有文字说明。 */
export function PawProgress({ total, current }: { total: number; current: number }) {
  return (
    <div aria-hidden="true" className="paws">
      {Array.from({ length: total }, (_, i) => (
        <svg key={i} viewBox="0 0 24 24" data-state={i < current ? "done" : i === current ? "now" : "next"}>
          <ellipse cx="12" cy="16.5" rx="6.2" ry="5" />
          <circle cx="4.6" cy="11" r="2.5" />
          <circle cx="9" cy="5.8" r="2.7" />
          <circle cx="15" cy="5.8" r="2.7" />
          <circle cx="19.4" cy="11" r="2.5" />
        </svg>
      ))}
    </div>
  );
}
