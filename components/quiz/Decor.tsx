// 测试页的装饰件：爪印进度。不进读屏。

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
