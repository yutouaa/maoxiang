import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { catFixtures } from "@/fixtures";
import { entryLabel } from "@/components/account/CreditsCard";
import { loadCopy } from "@/components/copy/load";
import CreditHint, { CreditShortage, isShort } from "@/components/credits/CreditHint";
import { untilSettled } from "@/components/credits/settled";
import GenerateBar from "@/components/result/GenerateBar";
import ReadingView from "@/components/result/ReadingView";
import { initStream } from "@/components/result/state";

const text = (node: React.ReactElement) => renderToStaticMarkup(node).replace(/<[^>]+>/g, "");
const copy = loadCopy("cat")!;

describe("点数的提示语", () => {
  it("没登录：说用多少、第一次登录送多少；登录了：说还有多少、没写成会退", () => {
    expect(text(<CreditHint credits={{ balance: null, pending: false }} />)).toBe("解读一次用 10 点，第一次登录送 15 点。");
    expect(text(<CreditHint credits={{ balance: 15, pending: false }} />)).toBe("解读一次用 10 点，你有 15 点。没写成会自动退回。");
  });

  it("没开点数什么也不说；不够时让位给提示条", () => {
    expect(text(<CreditHint credits={null} />)).toBe("");
    expect(text(<CreditHint credits={{ balance: 9, pending: false }} />)).toBe("");
    expect([undefined, null, 10, 9, 0].map((balance) => isShort(balance === undefined ? null : { balance, pending: false }))).toEqual([false, false, false, true, true]);
  });

  it("不够时的提示条：要多少、还有多少、充值能得多少，以及充值还没开放", () => {
    const out = renderToStaticMarkup(<CreditShortage balance={5} />);
    for (const s of ["点数不够了", "用 10 点", "你还有 5 点", "3.99 元可得 27 点", "充值还没开放"]) expect(out).toContain(s);
    expect(out).toContain('href="/account"');
  });

  it("手机上的生成按钮带上点数；不收点数时还是原来的字", () => {
    const bar = (cost?: number) => text(<GenerateBar features={null} vocab={null} recognizing={false} copy={copy.result.reading} cost={cost} onGenerate={() => {}} />);
    expect(bar(10)).toContain("生成解读（10 点）");
    expect(bar()).not.toContain("点）");
  });

  it("降级说明后面接上「已退回」；正常的解读不出现", () => {
    const view = (degradedReason: "model_error" | null) =>
      text(<ReadingView state={initStream({ ...catFixtures.exact.record.reading!, degradedReason })} copy={copy.result.reading} degradedNote="10 点已自动退回。" />);
    expect(view("model_error")).toContain("10 点已自动退回。");
    expect(view(null)).not.toContain("退回");
  });
});

describe("明细里每一笔的说法", () => {
  it("带上结果的名字；结果删了就不带", () => {
    expect(entryLabel({ kind: "signup", petName: null })).toBe("新账号赠送");
    expect(entryLabel({ kind: "purchase", petName: null })).toBe("充值");
    expect(entryLabel({ kind: "adjust", petName: null })).toBe("人工调整");
    expect(entryLabel({ kind: "reading", petName: "阿墨" })).toBe("「阿墨」生成解读");
    expect(entryLabel({ kind: "reading", petName: null })).toBe("生成解读");
    expect(entryLabel({ kind: "refund", petName: "阿墨" })).toBe("「阿墨」没写成，退回");
  });
});

describe("untilSettled：余额正要变时隔一会儿再问", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const asking = (...answers: ({ balance: number; pending: boolean } | null)[]) => vi.fn(async () => (answers.length > 1 ? answers.shift()! : answers[0]));

  it("已经是定数、或没开点数：只问一次", async () => {
    for (const answer of [{ balance: 5, pending: false }, null]) {
      const ask = asking(answer);
      expect(await untilSettled(ask)).toBe(answer);
      expect(ask).toHaveBeenCalledTimes(1);
    }
  });

  it("第一次问到的是退回之前的余额：等退回了再给", async () => {
    const got = untilSettled(asking({ balance: 5, pending: true }, { balance: 15, pending: false }));
    await vi.runAllTimersAsync();
    expect(await got).toEqual({ balance: 15, pending: false });
  });

  it("一直没结（别的页面正写着）：问四次就按眼下的说；离开页面就不再问", async () => {
    const ask = asking({ balance: 5, pending: true });
    const got = untilSettled(ask);
    await vi.runAllTimersAsync();
    expect(await got).toEqual({ balance: 5, pending: true });
    expect(ask).toHaveBeenCalledTimes(4);

    const gone = asking({ balance: 5, pending: true });
    const ctl = new AbortController();
    const left = untilSettled(gone, ctl.signal);
    ctl.abort();
    await vi.runAllTimersAsync();
    await left;
    expect(gone).toHaveBeenCalledTimes(1);
  });
});
