import InkLoader from "../ui/InkLoader";

/** 一条占位条 */
const Bar = ({ className }: { className: string }) => <div aria-hidden="true" className={`skeleton ${className}`} />;

/**
 * 取记录期间的骨架：形状对应盘面、流年流月、面相三块，记录一到就原地换成真内容，页面不跳。
 * 撑满一屏：记录到了页面变长，页脚本来在首屏里就会被推下去，算一次布局偏移；先把它放到首屏之外。
 */
export default function ResultSkeleton({ label }: { label: string }) {
  return (
    <div className="min-h-svh space-y-6 pt-6" aria-busy="true">
      <InkLoader label={label} className="reveal" />
      <Bar className="h-9 w-2/3" />
      <section className="rounded-sm border border-(--color-line) bg-ink-2 p-5">
        <Bar className="h-5 w-24" />
        <div className="mt-6 grid grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Bar key={i} className="h-24" />
          ))}
        </div>
        <div className="mt-5 space-y-3">
          <Bar className="h-4 w-full" />
          <Bar className="h-4 w-11/12" />
          <Bar className="h-4 w-4/5" />
        </div>
        <div className="mt-6 space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <Bar key={i} className="h-2" />
          ))}
        </div>
      </section>
      <section className="rounded-sm border border-(--color-line) bg-ink-2 p-5">
        <Bar className="h-5 w-28" />
        <div className="mt-5 grid grid-cols-2 gap-3">
          <Bar className="h-32" />
          <Bar className="h-32" />
        </div>
      </section>
    </div>
  );
}
