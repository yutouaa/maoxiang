/**
 * 山水画面：一张自绘的青绿山水（scripts/art/shanshui.mjs 生成），天空透明，露出下面的纸色；可选一轮红日，山脊上坐着这一物种的背影。
 * 图、日、背影在同一个等比的盒子里定位（见 globals.css 的 .shanshui），窗口怎么裁，背影都坐在山脊上。
 * 窄屏换竖幅。纯装饰，aria-hidden。
 */
export default function Shanshui({ figure, sun = false, priority = false }: { figure?: string | null; sun?: boolean; priority?: boolean }) {
  return (
    <div aria-hidden="true" className="shanshui">
      <div className="shanshui__stage">
        {/* 日轮在山后面，先画 */}
        {sun && <span className="shanshui__sun" />}
        <picture>
          <source media="(min-width: 48rem)" srcSet="/art/shanshui-wide.webp" width={2200} height={880} />
          {/* eslint-disable-next-line @next/next/no-img-element -- 已按两种尺寸切好的静态图，不走图片优化 */}
          <img src="/art/shanshui-tall.webp" alt="" width={900} height={760} decoding="async" fetchPriority={priority ? "high" : undefined} />
        </picture>
        {figure && (
          // eslint-disable-next-line @next/next/no-img-element -- 内联 SVG
          <img className="shanshui__figure" src={figure} alt="" width={400} height={440} />
        )}
      </div>
    </div>
  );
}
