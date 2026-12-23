import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { entryLabel } from "@/components/account/CreditsCard";
import CreditBalance from "@/components/credits/CreditBalance";
import { untilSettled } from "@/components/credits/settled";
import ShortageDialog from "@/components/credits/ShortageDialog";
import { isShort } from "@/components/credits/store";
import { TOP_UP_NOTE } from "@/components/credits/top-up";
import { CreditError } from "@/lib/credits/errors";

const text = (node: React.ReactElement) => renderToStaticMarkup(node).replace(/<[^>]+>/g, "");
const answer = (balance: number | null, pending = false) => ({ balance, pending });

describe("页面上不提点数", () => {
  const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8").replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, "");

  it("起盘页、结果页的组件里没有「点数」「N 点」这类字样，只在弹框、页头的小块和账号页里说", () => {
    const files = ["components/input", "components/result", "components/photo"].flatMap((dir) => readdirSync(path.join(process.cwd(), dir)).filter((f) => /\.tsx?$/.test(f)).map((f) => `${dir}/${f}`));
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) expect(read(file), file).not.toMatch(/点数|\d\s*点|_COST\}\s*点|充值/);
  });

  it("弹框：要多少、还有多少照服务端说的，充值还没开放，不推价钱", () => {
    const message = new CreditError(5).message;
    const out = text(<ShortageDialog message={message} onClose={() => {}}>填好的内容都还留着。</ShortageDialog>);
    for (const s of ["点数不够了", "解读一次用 10 点，现在还有 5 点。", "填好的内容都还留着。", "充值还没开放。", "知道了"]) expect(out).toContain(s);
    expect(out).not.toContain("元");
    expect(TOP_UP_NOTE).toBe("3.99 元可得 27 点，充值还没开放。");
  });

  it("页头：服务端渲染时什么也不出现，等浏览器问到余额再说", () => {
    expect(renderToStaticMarkup(<CreditBalance />)).toBe("");
  });

  it("不到 10 点才算不够；没登录、没开点数不算", () => {
    expect([null, answer(null), answer(10), answer(9), answer(0)].map(isShort)).toEqual([false, false, false, true, true]);
  });
});

describe("余额整站共用一份", () => {
  beforeEach(() => void vi.resetModules());
  const load = () => import("@/components/credits/store");

  it("谁问的都记下；有人正在问、问到过，页头就不用再问", async () => {
    const store = await load();
    expect(store.creditsUnknown()).toBe(true);
    const answered = store.askingCredits();
    expect(store.creditsUnknown()).toBe(false);
    answered(answer(15));
    expect(store.readCredits()).toEqual(answer(15));
    expect(store.creditsUnknown()).toBe(false);
  });

  it("没问到：保持原样，下次还会再问", async () => {
    const store = await load();
    store.askingCredits()(undefined);
    expect(store.creditsUnknown()).toBe(true);
    store.askingCredits()(answer(15));
    store.askingCredits()(undefined);
    expect(store.readCredits()).toEqual(answer(15));
  });

  it("先问的后到：不盖掉更新的余额；后问的没问到，先问的照样算数", async () => {
    const store = await load();
    const [early, late] = [store.askingCredits(), store.askingCredits()];
    late(answer(5));
    early(answer(15));
    expect(store.readCredits()).toEqual(answer(5));

    const [slow, failed] = [store.askingCredits(), store.askingCredits()];
    failed(undefined);
    slow(answer(32));
    expect(store.readCredits()).toEqual(answer(32));
  });

  it("退出登录：马上收起，还在路上的旧余额也不要；没开点数的仍是没开", async () => {
    const store = await load();
    store.askingCredits()(answer(15));
    const onTheWay = store.askingCredits();
    store.forgetBalance();
    onTheWay(answer(15));
    expect(store.readCredits()).toEqual(answer(null));

    store.askingCredits()(null);
    store.forgetBalance();
    expect(store.readCredits()).toBeNull();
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
