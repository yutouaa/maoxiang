import InkLoader from "../ui/InkLoader";

/** 一条占位条 */
const Bar = ({ className }: { className: string }) => <div aria-hidden="true" className={`skeleton ${className}`} />;

const BLOCK = "frame p-5 sm:p-8";

/**
 * 取记录期间的骨架：形状与高度对应真实的盘面、流年流月、面相、解读几块，宽屏同样分两栏，
 * 记录一到就原地换成真内容，页面不跳。
 * 高度取自真实内容（实测：盘面约 41–43rem，流年流月约 19.5–29rem，面相约 27–32rem，解读卡生成前约 12rem），
 * 题头与真实的 PageHead 同高（撑高的是同字号的一个空格），盘面从同一个位置起笔；加载提示就放在题头里，不再另占一行把整页往下推。
 * 撑满一屏：记录到了页面变长，页脚本来在首屏里就会被推下去，算一次布局偏移；先把它放到首屏之外。
 */
export default function ResultSkeleton({ label }: { label: string }) {
  return (
    <>
      <div className="page-head bleed-pad on-deep">
        <div className="page-title flex items-center">
          {"\u00a0"}
          <InkLoader label={label} className="reveal font-sans" />
        </div>
      </div>
    <div className="wide-page grid min-h-svh content-start gap-6 pt-8 sm:pt-12 lg:grid-cols-[5fr_6fr] lg:gap-x-10" aria-busy="true">

      <div className="min-w-0 space-y-6">
        <section className={`${BLOCK} on-deep damask h-[43rem] lg:h-[41rem]`}>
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
        <section className={`${BLOCK} h-[29rem] min-[30rem]:h-[20rem]`}>
          <Bar className="h-5 w-28" />
          <div className="mt-5 grid gap-5 min-[30rem]:grid-cols-2 min-[30rem]:gap-10">
            <Bar className="h-28" />
            <Bar className="h-28" />
          </div>
        </section>
      </div>

      <div className="min-w-0 space-y-6">
        <section className={`${BLOCK} min-h-[32rem] lg:min-h-[27rem]`}>
          <Bar className="h-5 w-20" />
          <div className="mt-5 flex flex-wrap gap-2">
            <Bar className="h-9 w-28 rounded-full" />
            <Bar className="h-9 w-24 rounded-full" />
            <Bar className="h-9 w-32 rounded-full" />
          </div>
        </section>
        <section className={`${BLOCK} min-h-[13rem] lg:min-h-[11.5rem]`}>
          <Bar className="h-5 w-16" />
          <Bar className="mt-5 h-11 w-full" />
        </section>
      </div>
    </div>
    </>
  );
}
