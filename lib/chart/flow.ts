/**
 * T3-3：流年、流月。
 *
 * 取「此刻」所在的干支年（立春为界）与干支月（节为界），精确到秒。
 * 与出生不同，「现在」是一个确定的时刻，所以交节日当天以交节时刻前后为准，不用正午。
 */
import { type JieMoment, ganzhiAt, isBefore, jieSpanAt, lichunOf } from "./calendar";
import { type ShanghaiDateTime, formatDate, formatIso, readNow } from "./clock";
import { splitGanzhi, tenGodOf } from "./facts";
import { relationsAgainstNatal } from "./relations";
import type { ChartFlow, ChartJSON, Clock, FlowItem, NatalPillarKey } from "./types";

/** 流年流月只依赖命局的三柱与日主，所以参数只取这两项。 */
export type FlowBasis = Pick<ChartJSON, "pillars" | "dayMaster">;

function dateOf(m: JieMoment): string {
  return formatDate(m.time.year, m.time.month, m.time.day);
}

function flowItem(
  basis: FlowBasis,
  ganzhi: string,
  start: JieMoment,
  end: JieMoment,
): FlowItem {
  const natal: Record<NatalPillarKey, string> = {
    year: basis.pillars.year.branch,
    month: basis.pillars.month.branch,
    day: basis.pillars.day.branch,
  };
  const { stem, branch } = splitGanzhi(ganzhi);
  return {
    ganzhi,
    tenGod: tenGodOf(basis.dayMaster.stem, stem),
    relations: relationsAgainstNatal(branch, natal),
    from: dateOf(start),
    to: dateOf(end),
  };
}

/** 此刻所在干支年的起止：本年立春到下一年立春。 */
function yearSpanAt(now: ShanghaiDateTime): { start: JieMoment; end: JieMoment } {
  const thisLichun = lichunOf(now.year);
  if (isBefore(now, thisLichun.time)) {
    return { start: lichunOf(now.year - 1), end: thisLichun };
  }
  return { start: thisLichun, end: lichunOf(now.year + 1) };
}

export function computeFlow(basis: FlowBasis, clock: Clock): ChartFlow {
  const now = readNow(clock);
  const gz = ganzhiAt(now);
  const yearSpan = yearSpanAt(now);
  const monthSpan = jieSpanAt(now);
  return {
    asOf: formatIso(now),
    year: flowItem(basis, gz.year, yearSpan.start, yearSpan.end),
    month: flowItem(basis, gz.month, monthSpan.start, monthSpan.end),
  };
}
