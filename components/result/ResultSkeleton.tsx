import InkLoader from "../ui/InkLoader";

/** 一条占位条 */
const Bar = ({ className }: { className: string }) => <div aria-hidden="true" className={`skeleton ${className}`} />;

const BLOCK = "frame px-5 py-6 sm:p-9";

/**
 * 取记录期间的骨架：形状与高度对应真实的盘面、流年流月、面相、解读几块，宽屏同样分两栏，
 * 记录一到就原地换成真内容，页面不跳。
 * 高度取自真实内容（实测：盘面单栏约 52–54rem、平板竖屏分左右两半约 31.5rem，流年流月约 23–35rem，面相约 30–35rem，解读卡生成前约 9.6rem、宽屏带按钮约 14.4rem），
 * 题头与真实的 PageHead 同高（撑高的是同字号的一个空格），盘面从同一个位置起笔；加载提示就放在题头里，不再另占一行把整页往下推。
 * 撑满一屏：记录到了页面变长，页脚本来在首屏里就会被推下去，算一次布局偏移；先把它放到首屏之外。
 */
export default function ResultSkeleton({ label }: { label: string }) {
  return (
    <>
      <div className="page-head bleed-pad on-deep">
        <div className="page-title flex items-center">
          {"\u00a0"}
          <InkLoader label={label} className="reveal font-kai" />
        </div>
      </div>
    <div className="wide-page grid min-h-svh content-start gap-6 pt-8 sm:gap-8 sm:pt-12 lg:grid-cols-[5fr_6fr] lg:gap-x-10" aria-busy="true">

      <div className="min-w-0 space-y-6 sm:space-y-8">
        <section className={`${BLOCK} on-deep damask h-[52.2rem] md:h-[31.5rem] lg:h-[54rem]`}>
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
        <section className={`${BLOCK} h-[34.7rem] min-[30rem]:h-[23rem] lg:h-[24.8rem]`}>
          <Bar className="h-5 w-28" />
          <div className="mt-5 grid gap-5 min-[30rem]:grid-cols-2 min-[30rem]:gap-10">
            <Bar className="h-28" />
            <Bar className="h-28" />
          </div>
        </section>
      </div>

      <div className="min-w-0 space-y-6 sm:space-y-8">
        <section className={`${BLOCK} min-h-[34.7rem] sm:min-h-[30rem] lg:min-h-[31.8rem]`}>
          <Bar className="h-5 w-20" />
          <div className="mt-5 space-y-3">
            <Bar className="h-10" />
            <Bar className="h-10" />
            <Bar className="h-10" />
          </div>
        </section>
        <section className={`${BLOCK} min-h-[9.6rem] lg:min-h-[14.4rem]`}>
          <Bar className="h-5 w-16" />
          <Bar className="mt-5 h-11 w-full" />
        </section>
      </div>
    </div>
    </>
  );
}
