import { memo, type CSSProperties } from "react";
import type { ChartJSON, Pillar } from "@/lib/contracts";
import { fill } from "../copy/fill";
import type { SpeciesCopy } from "../copy/schema";
import Card from "../ui/Card";
import Chip from "../ui/Chip";

type ChartCopy = SpeciesCopy["result"]["chart"];

const ELEMENTS = ["木", "火", "土", "金", "水"] as const;
/** 五行柱的填充色（仅装饰；数值与名称都以文字呈现，不靠颜色传达信息） */
const ELEMENT_COLOR: Record<(typeof ELEMENTS)[number], string> = {
  木: "#8fc09a",
  火: "#f0957c",
  土: "#e2ba6a",
  金: "#f3e4d8",
  水: "#93bfdc",
};

const COLUMNS = ["year", "month", "day"] as const;

function sourceLabel(p: Pillar, copy: ChartCopy): string | null {
  return p.source === "birth" ? null : copy.source[p.source];
}

/** 条长占最大值的百分比，保留一位小数（样式里不需要更细） */
const barWidth = (value: number, max: number) => `${Math.round((value / max) * 1000) / 10}%`;

/**
 * 盘面：三柱表、日主一句、五行分布、模式与交节说明。无时柱的列固定显示「无」。
 * memo：解读流式输出时结果页每收到一段文字都会重渲染，盘面的属性（记录里的 chart 与文案）不变，直接跳过。
 */
export default memo(function ChartPanel({ chart, copy }: { chart: ChartJSON; copy: ChartCopy }) {
  const { pillars } = chart;
  const allAdoption = COLUMNS.every((k) => pillars[k].source === "adoption");
  const anySource = !allAdoption && COLUMNS.some((k) => sourceLabel(pillars[k], copy));
  const max = Math.max(1, ...ELEMENTS.map((e) => chart.elements[e]));
  const dm = chart.dayMaster;
  const notes = COLUMNS.flatMap((k) => (pillars[k].note ? [{ key: k, note: pillars[k].note as string }] : []));

  return (
    <Card
      id="chart"
      seal="盘"
      tone="deep"
      title={copy.title}
      aside={allAdoption ? <Chip tone="cinnabar">{copy.source.adoption}</Chip> : undefined}
    >
      <table className="w-full table-fixed border-collapse text-center">
        <caption className="sr-only">{copy.title}</caption>
        <thead>
          <tr>
            <td className="w-[2.75rem] xs:w-[3.2rem]" />
            {COLUMNS.map((k) => (
              <th key={k} scope="col" className="font-song pb-3 text-sm font-semibold tracking-[0.12em] text-paper-dim">
                {copy.pillarNames[k]}
              </th>
            ))}
            <th scope="col" className="font-song pb-3 text-sm font-semibold tracking-[0.12em] text-paper-dim">
              {copy.pillarNames.hour}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            {/* 行标签格：读屏念「干支」。不要用 sr-only 的 th 另占一格——绝对定位的单元格在 Chromium 里仍会生成一列，整行会右移一格 */}
            <th scope="row" className="font-normal">
              <span className="sr-only">干支</span>
            </th>
            {COLUMNS.map((k, i) => (
              <td key={k} className="pt-1 pb-4">
                {/* 干支牌：天干在上、地支在下，日柱（命主自己）是实金的一块；读屏念完整的干支，aria-label 不能挂在无角色的 span 上，所以用 sr-only 文字 */}
                <span className="sr-only">{pillars[k].ganzhi}</span>
                {/* 年、月、日、时四柱依次墨迹晕开，在卡片浮起之后（基数 4 ≈ 0.3 秒） */}
                <span className="ink-in plaque" data-self={k === "day" || undefined} style={{ "--i": i + 4 } as CSSProperties} aria-hidden="true">
                  <span>{pillars[k].stem}</span>
                  <span>{pillars[k].branch}</span>
                </span>
              </td>
            ))}
            <td className="h-px pt-1 pb-4">
              <span className="ink-in plaque h-full" data-none="true" style={{ "--i": 7 } as CSSProperties}>
                {copy.hourNone}
              </span>
            </td>
          </tr>
          <tr>
            <th scope="row" className="border-t border-(--color-line) py-2 text-left text-xs font-normal text-paper-dim">
              {copy.rows.element}
            </th>
            {COLUMNS.map((k) => (
              <td key={k} className="border-t border-(--color-line) py-2 text-[0.8125rem] xs:text-sm">
                {pillars[k].stemElement}
                <span className="text-paper-dim"> · </span>
                {pillars[k].branchElement}
              </td>
            ))}
            <td className="border-t border-(--color-line) py-2 text-[0.8125rem] text-paper-dim xs:text-sm">{copy.hourNone}</td>
          </tr>
          <tr>
            <th scope="row" className="border-t border-(--color-line) py-2 text-left text-xs font-normal text-paper-dim">
              {copy.rows.tenGod}
            </th>
            {COLUMNS.map((k) => (
              <td key={k} className="border-t border-(--color-line) py-2 text-[0.8125rem] xs:text-sm">
                {pillars[k].tenGod ?? <span className="text-gold">{copy.dayIsSelf}</span>}
              </td>
            ))}
            <td className="border-t border-(--color-line) py-2 text-[0.8125rem] text-paper-dim xs:text-sm">{copy.hourNone}</td>
          </tr>
          <tr>
            <th scope="row" className="border-t border-(--color-line) py-2 text-left text-xs font-normal text-paper-dim">
              {copy.rows.nayin}
            </th>
            {COLUMNS.map((k) => (
              <td key={k} className="border-t border-(--color-line) py-2 text-[0.8125rem] xs:text-sm">
                {pillars[k].nayin}
              </td>
            ))}
            <td className="border-t border-(--color-line) py-2 text-[0.8125rem] text-paper-dim xs:text-sm">{copy.hourNone}</td>
          </tr>
          {anySource && (
            <tr>
              <th scope="row" className="font-normal">
                <span className="sr-only">来源</span>
              </th>
              {COLUMNS.map((k) => {
                const label = sourceLabel(pillars[k], copy);
                return (
                  <td key={k} className="pt-2">
                    {label && <Chip tone="cinnabar" variant="tag">{label}</Chip>}
                  </td>
                );
              })}
              <td />
            </tr>
          )}
        </tbody>
      </table>
      <p className="mt-4 text-xs leading-6 text-paper-dim">{copy.hourWhy}</p>
      {/* 术语说明收成一行可展开的字：原生 details，触屏、键盘、读屏都能用（title 提示在触屏上看不到）；箭头沿用引文展开的 .cite */}
      <details className="cite">
        <summary className="flex min-h-11 cursor-pointer items-center gap-x-2 text-xs text-gold">{copy.glossary.summary}</summary>
        <div className="pb-2 text-xs leading-6 text-paper-dim">
          <p>
            <span className="text-paper">{copy.rows.tenGod}</span>：{copy.glossary.tenGod}
          </p>
          <p className="mt-1">
            <span className="text-paper">{copy.rows.nayin}</span>：{copy.glossary.nayin}
          </p>
        </div>
      </details>

      <p className="font-song mt-5 border-y border-(--color-line) py-4 text-lg leading-8 font-semibold text-gold">
        {fill(copy.dayMaster.summary, {
          stem: dm.stem,
          element: dm.element,
          yinYang: dm.yinYang === "yin" ? copy.dayMaster.yin : copy.dayMaster.yang,
          monthGanzhi: pillars.month.ganzhi,
          state: dm.seasonState,
        })}
      </p>

      <h3 className="mt-7 text-lg tracking-[0.1em] text-paper">{copy.elements.title}</h3>
      {/*
        五行条整体是一张图：读屏只念一遍「五行分布：木2，火0……」（role=img 让里面的行不再重复念，也不会因为
        list-style: none 在 Safari 里丢掉列表角色）。名称与数字都写在行里，颜色只是装饰，色盲也读得出；
        0 的行字调暗，条本身不画（轨道用金线色，比墨底看得清）。
      */}
      <div
        role="img"
        className="mt-3 space-y-2"
        aria-label={fill(copy.elements.aria, { list: ELEMENTS.map((e) => `${copy.elements.names[e]}${chart.elements[e]}`).join("，") })}
      >
        {ELEMENTS.map((e, i) => (
          <div key={e} className={`flex items-center gap-3 text-sm ${chart.elements[e] === 0 ? "text-paper-dim" : ""}`}>
            <span className="w-6 shrink-0 font-song text-base font-semibold">{copy.elements.names[e]}</span>
            <span className="h-2.5 flex-1 bg-ink-3">
              <span
                className="bar-grow block h-full"
                style={{ width: barWidth(chart.elements[e], max), background: ELEMENT_COLOR[e], "--i": i } as CSSProperties}
              />
            </span>
            <span className="w-8 shrink-0 text-right tabular-nums">{chart.elements[e]}</span>
          </div>
        ))}
      </div>

      <div className="mt-6 space-y-1 text-sm leading-7 text-paper-dim">
        {/* 只写引擎没说的：到家日盘、只知年月、交节日，各柱的 note 与引擎的 warnings 已经把起算依据和交节前后的柱说全了，这里不再复述 */}
        {chart.mode === "exact" && <p>{copy.mode.exact}</p>}
        {notes.map((n) => (
          <p key={n.key}>
            {copy.pillarNames[n.key]}：{n.note}
          </p>
        ))}
        {chart.warnings.map((w) => (
          <p key={w}>
            {copy.notes}：{w}
          </p>
        ))}
      </div>
    </Card>
  );
});
