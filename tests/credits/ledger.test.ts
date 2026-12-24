import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fixedClock, type Clock } from "@/lib/contracts";
import { STALE_HOLD_MS, createCreditLedger, isCreditError, type CreditLedger } from "@/lib/credits";
import { READING_COST, SIGNUP_GRANT, TOP_UP, readingsLeft } from "@/lib/credits/rules";
import { atomic, openDatabase } from "@/lib/platform/sqlite";

/** 账本本身：不经过路由，直接对着内存库验证每一条规则。 */
const T0 = "2026-12-23T04:00:00.000Z";
let db: DatabaseSync;
let now: Clock;
let ledger: CreditLedger;
const clock: Clock = { now: () => now.now() };
const later = (ms: number) => void (now = fixedClock(new Date(Date.parse(T0) + ms).toISOString()));

function addUser(id: string, phone: string | null) {
  db.prepare('INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt, phoneNumber, phoneNumberVerified) VALUES (?, ?, ?, 0, ?, ?, ?, 1)').run(
    id,
    id,
    `${id}@example.invalid`,
    T0,
    T0,
    phone,
  );
}
const kinds = (user: string) => ledger.entries(user, 50).map((e) => [e.kind, e.delta, e.balanceAfter]);
const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
/** 任何时候都该成立：最后一笔的余额等于全部增减之和，且每一笔都接得上前一笔 */
function expectConsistent(user: string) {
  const rows = db.prepare("SELECT delta, balance_after AS b FROM credit_entries WHERE user_id = ? ORDER BY id").all(user) as { delta: number; b: number }[];
  let sum = 0;
  for (const r of rows) {
    sum += r.delta;
    expect(r.b).toBe(sum);
  }
  expect(ledger.balance(user)).toBe(sum);
}
const thrown = (fn: () => unknown): unknown => {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error("应当抛错");
};

beforeEach(() => {
  now = fixedClock(T0);
  db = openDatabase(":memory:");
  ledger = createCreditLedger({ db, secret: "s".repeat(32), clock });
  addUser("a", "+8613800138000");
  addUser("b", "+8613900139000");
});
afterEach(() => db.close());

describe("规则里的数字（用户定的）", () => {
  it("一次 10 点、新账号送 15 点、3.99 元 27 点", () => {
    expect([READING_COST, SIGNUP_GRANT, TOP_UP.yuan, TOP_UP.points]).toEqual([10, 15, "3.99", 27]);
  });

  it("还够几次：向下取整，不出负数", () => {
    expect([0, 9, 10, 15, 27, 42].map(readingsLeft)).toEqual([0, 0, 1, 1, 2, 4]);
  });
});

describe("新账号赠送", () => {
  it("第一次读余额就到账，反复读只有一笔", () => {
    expect(ledger.balance("a")).toBe(15);
    expect(ledger.balance("a")).toBe(15);
    expect(kinds("a")).toEqual([["signup", 15, 15]]);
  });

  it("同一个手机号注销再注册不再送；别的号码照送", () => {
    ledger.balance("a");
    db.prepare('DELETE FROM "user" WHERE id = ?').run("a");
    addUser("a2", "+8613800138000");
    expect(ledger.balance("a2")).toBe(0);
    expect(ledger.balance("b")).toBe(15);
  });

  it("领取记录里没有手机号原文", () => {
    ledger.balance("a");
    const rows = JSON.stringify(db.prepare("SELECT * FROM credit_signup_claims").all());
    expect(rows).not.toContain("13800138000");
    expect(rows).toMatch(/[0-9a-f]{32}/);
  });

  it("没有这个账号：余额 0，不留领取记录", () => {
    expect(ledger.balance("nobody")).toBe(0);
    expect(count("credit_signup_claims")).toBe(0);
  });
});

describe("扣与退", () => {
  it("写成了：扣 10 点，不退", () => {
    ledger.charge("a", "r1");
    expect(ledger.balance("a")).toBe(5);
    ledger.settle("r1", true);
    expect(kinds("a")).toEqual([
      ["reading", -10, 5],
      ["signup", 15, 15],
    ]);
    expect(count("credit_holds")).toBe(0);
    expectConsistent("a");
  });

  it("pending：扣了还没结时为真，结完、退完都不是；别人的不算", () => {
    expect(ledger.pending("a")).toBe(false);
    ledger.charge("a", "r1");
    expect([ledger.pending("a"), ledger.pending("b")]).toEqual([true, false]);
    ledger.settle("r1", false);
    expect(ledger.pending("a")).toBe(false);
  });

  it("没写成：退回，两笔都留在明细里；再结一次什么也不发生", () => {
    ledger.charge("a", "r1");
    ledger.settle("r1", false);
    ledger.settle("r1", false);
    ledger.settle("r1", true);
    expect(kinds("a")).toEqual([
      ["refund", 10, 15],
      ["reading", -10, 5],
      ["signup", 15, 15],
    ]);
    expectConsistent("a");
  });

  it("同一份结果可以失败、退回、再来，每次都对得上", () => {
    for (let i = 0; i < 3; i++) {
      ledger.charge("a", "r1");
      ledger.settle("r1", false);
    }
    ledger.charge("a", "r1");
    ledger.settle("r1", true);
    expect(ledger.balance("a")).toBe(5);
    expectConsistent("a");
  });

  describe("看到正文再断开（settleCut）", () => {
    const DAY = 24 * 3600 * 1000;

    it("每个账号每天只退一次，换别的结果也一样；第二天又有一次；别的账号不受影响", () => {
      ledger.grant("a", { kind: "adjust", points: 100, key: "x" });
      const cut = (id: string) => {
        ledger.charge("a", id);
        ledger.settleCut(id);
        return ledger.balance("a");
      };
      expect(cut("r1")).toBe(115); // 退了
      expect(cut("r2")).toBe(105); // 今天退过了
      expect(cut("r3")).toBe(95);
      later(DAY);
      expect(cut("r4")).toBe(95); // 新的一天，退了
      expect(cut("r5")).toBe(85);
      ledger.charge("b", "r6");
      ledger.settleCut("r6");
      expect(ledger.balance("b")).toBe(15);
      expect(count("credit_holds")).toBe(0);
      expectConsistent("a");
    });

    it("按上海的日历日算，不是按 24 小时", () => {
      ledger.grant("a", { kind: "adjust", points: 100, key: "x" });
      const at = (iso: string) => void (now = fixedClock(iso));
      const cut = (id: string) => {
        const before = ledger.balance("a");
        ledger.charge("a", id);
        ledger.settleCut(id);
        return ledger.balance("a") - before;
      };
      at("2026-12-23T15:59:00Z"); // 上海 23:59
      expect(cut("r1")).toBe(0);
      expect(cut("r2")).toBe(-10);
      at("2026-12-23T16:01:00Z"); // 上海次日 00:01
      expect(cut("r3")).toBe(0);
    });

    it("没退的那次算付过：同一份结果再生成不另扣，余额不够也能接着来，写成了就结清", () => {
      ledger.charge("a", "r0");
      ledger.settleCut("r0"); // 今天的一次用掉
      ledger.charge("a", "r1");
      ledger.settleCut("r1");
      expect(ledger.balance("a")).toBe(5);
      expect(isCreditError(thrown(() => ledger.requireEnough("a", "r2")))).toBe(true);
      expect(isCreditError(thrown(() => ledger.requireEnough("b2", "r1")))).toBe(true); // 别人不能用这一笔
      ledger.requireEnough("a", "r1");
      ledger.charge("a", "r1");
      expect([ledger.balance("a"), ledger.pending("a")]).toEqual([5, true]);
      ledger.settle("r1", true);
      expect(ledger.balance("a")).toBe(5);
      expectConsistent("a");
    });

    it("付过的那次再生成时模型失败：退回一次，之后再来要重新扣", () => {
      ledger.charge("a", "r0");
      ledger.settleCut("r0");
      ledger.charge("a", "r1");
      ledger.settleCut("r1");
      ledger.charge("a", "r1");
      ledger.settle("r1", false);
      expect(ledger.balance("a")).toBe(15);
      ledger.charge("a", "r1");
      expect(ledger.balance("a")).toBe(5);
      ledger.settleCut("r1");
      ledger.charge("a", "r1");
      ledger.settle("r1", false);
      expect(ledger.balance("a")).toBe(15);
      expectConsistent("a");
    });

    it("付过的那次再生成到一半又断开：还是那一笔，第二天也只退一次", () => {
      ledger.charge("a", "r0");
      ledger.settleCut("r0");
      for (let i = 0; i < 5; i++) {
        ledger.charge("a", "r1");
        ledger.settleCut("r1");
        expect(ledger.balance("a")).toBe(5);
      }
      later(DAY);
      ledger.charge("a", "r1");
      ledger.settleCut("r1");
      expect(ledger.balance("a")).toBe(15);
      ledger.charge("a", "r1");
      ledger.settleCut("r1");
      expect(ledger.balance("a")).toBe(5);
      expectConsistent("a");
    });

    it("没扣过、已经结过的：什么都不做，也不占当天的一次", () => {
      ledger.settleCut("nope");
      ledger.charge("a", "r1");
      ledger.settle("r1", true);
      ledger.settleCut("r1");
      expect(ledger.balance("a")).toBe(5);
      ledger.grant("a", { kind: "adjust", points: 10, key: "x" });
      ledger.charge("a", "r2");
      ledger.settleCut("r2");
      expect(ledger.balance("a")).toBe(15);
    });
  });

  it("扣了还没结又来一次（上次崩了）：接着用那一笔，不扣第二次", () => {
    ledger.charge("a", "r1");
    ledger.charge("a", "r1");
    expect(ledger.balance("a")).toBe(5);
    ledger.settle("r1", true);
    expect(ledger.balance("a")).toBe(5);
  });

  it("别的账号留下的未完成：先退给人家，再从自己这里扣", () => {
    ledger.charge("a", "r1");
    ledger.charge("b", "r1");
    expect([ledger.balance("a"), ledger.balance("b")]).toEqual([15, 5]);
    ledger.settle("r1", true);
    expect([ledger.balance("a"), ledger.balance("b")]).toEqual([15, 5]);
  });

  it("15 点同时开两份：第二份扣不了，余额不会变负", () => {
    ledger.charge("a", "r1");
    const e = thrown(() => ledger.charge("a", "r2"));
    expect(isCreditError(e)).toBe(true);
    expect(e).toMatchObject({ code: "insufficient_credits", status: 402, balance: 5 });
    expect(ledger.balance("a")).toBe(5);
    expect(count("credit_holds")).toBe(1);
  });

  it("requireEnough：不够就抛；这份已经扣过还没写完的算够，别人的不算", () => {
    ledger.requireEnough("a");
    ledger.charge("a", "r1");
    expect(isCreditError(thrown(() => ledger.requireEnough("a")))).toBe(true);
    expect(isCreditError(thrown(() => ledger.requireEnough("a", "r2")))).toBe(true);
    ledger.requireEnough("a", "r1");
    ledger.charge("b", "r3");
    expect(isCreditError(thrown(() => ledger.requireEnough("a", "r3")))).toBe(true);
  });

  it("没有账号就动点数：拦下（401），不白送", () => {
    expect(thrown(() => ledger.requireEnough(null))).toMatchObject({ code: "unauthorized", status: 401 });
    expect(thrown(() => ledger.charge(null, "r1"))).toMatchObject({ code: "unauthorized" });
  });
});

describe("崩溃留下的未完成", () => {
  const saveReading = (id: string, generatedBy: "llm" | "rules" | null) =>
    db
      .prepare(
        `INSERT INTO readings (id, species, status, input_json, chart_json, reading_json, delete_token_hash, created_at, expires_at)
         VALUES (?, 'x', ?, '{"name":"阿墨"}', '{}', ?, 'h', ?, ?)`,
      )
      .run(id, generatedBy ? "ready" : "draft", generatedBy && JSON.stringify({ generatedBy }), T0, "2027-06-01T00:00:00.000Z");

  it("没到时候不动，过了时候读余额就退回", () => {
    ledger.charge("a", "r1");
    later(STALE_HOLD_MS - 1);
    expect(ledger.balance("a")).toBe(5);
    later(STALE_HOLD_MS);
    expect(ledger.balance("a")).toBe(15);
    expectConsistent("a");
  });

  it("解读已经存好、只差结账：AI 写的算用掉，简版的退回", () => {
    saveReading("r1", "llm");
    saveReading("r2", "rules");
    ledger.charge("a", "r1");
    ledger.charge("b", "r2");
    later(STALE_HOLD_MS);
    expect(ledger.releaseStale()).toBe(2);
    expect([ledger.balance("a"), ledger.balance("b")]).toEqual([5, 15]);
    expect(ledger.releaseStale()).toBe(0);
  });

  it("重试会刷新时间：正在写的那一次不会被当成崩溃退掉", () => {
    ledger.charge("a", "r1");
    later(STALE_HOLD_MS - 1000);
    ledger.charge("a", "r1");
    later(STALE_HOLD_MS + 1000);
    expect(ledger.balance("a")).toBe(5);
  });

  it("明细带上那份结果里的名字；结果删了就没有名字，账还在", () => {
    saveReading("r1", null);
    ledger.charge("a", "r1");
    expect(ledger.entries("a", 1)[0]).toEqual({ id: expect.any(Number), kind: "reading", delta: -10, balanceAfter: 5, at: T0, petName: "阿墨" });
    db.prepare("DELETE FROM readings WHERE id = 'r1'").run();
    expect(ledger.entries("a", 1)[0]).toMatchObject({ kind: "reading", petName: null });
  });
});

describe("到账", () => {
  it("充值：先有赠送再加；同一个订单号重复到账只记一次", () => {
    expect(ledger.grant("a", { kind: "purchase", points: 27, key: "order:1" })).toEqual({ balance: 42, applied: true });
    expect(ledger.grant("a", { kind: "purchase", points: 27, key: "order:1" })).toEqual({ balance: 42, applied: false });
    expect(ledger.grant("a", { kind: "purchase", points: 27, key: "order:2" })).toEqual({ balance: 69, applied: true });
    expectConsistent("a");
  });

  it("人工扣减扣不到负数；0、小数、非数一律不收", () => {
    expect(ledger.grant("a", { kind: "adjust", points: -15, key: "k1" }).balance).toBe(0);
    expect(isCreditError(thrown(() => ledger.grant("a", { kind: "adjust", points: -1, key: "k2" })))).toBe(true);
    for (const points of [0, 1.5, NaN, Infinity]) expect(() => ledger.grant("a", { kind: "adjust", points, key: "k3" })).toThrow(RangeError);
    expect(ledger.balance("a")).toBe(0);
  });
});

describe("库里的约束", () => {
  it("流水不能改；余额不能为负；点数只能是整数", () => {
    ledger.balance("a");
    expect(() => db.exec("UPDATE credit_entries SET delta = 999")).toThrow(/append-only/);
    const add = (delta: number, after: number) =>
      db.prepare("INSERT INTO credit_entries (user_id, kind, delta, balance_after, at) VALUES ('a', 'adjust', ?, ?, ?)").run(delta, after, T0);
    expect(() => add(-20, -5)).toThrow(/CHECK/);
    expect(() => add(1.5, 16.5)).toThrow(/CHECK/);
  });

  it("注销账号：流水与未完成一起删，领取记录留着", () => {
    ledger.charge("a", "r1");
    db.prepare('DELETE FROM "user" WHERE id = ?').run("a");
    expect([count("credit_entries"), count("credit_holds"), count("credit_signup_claims")]).toEqual([0, 0, 1]);
    ledger.settle("r1", false); // 正在写的那一次照常收尾，什么也不做
    expect(count("credit_entries")).toBe(0);
  });
});

describe("atomic", () => {
  it("中途抛错：前面写的都不算", () => {
    expect(() =>
      atomic(db, () => {
        db.exec(`INSERT INTO credit_signup_claims VALUES ('x', '${T0}')`);
        throw new Error("半路");
      }),
    ).toThrow("半路");
    expect(count("credit_signup_claims")).toBe(0);
    expect(ledger.balance("a")).toBe(15); // 连接没有卡在事务里
  });

  it("外面已经有事务时嵌在里面：自己回滚不影响外层，外层回滚一起没", () => {
    db.exec("BEGIN");
    expect(ledger.balance("a")).toBe(15);
    ledger.charge("a", "r1");
    expect(isCreditError(thrown(() => ledger.charge("a", "r2")))).toBe(true);
    expect(ledger.balance("a")).toBe(5);
    db.exec("ROLLBACK");
    expect(count("credit_entries")).toBe(0);
    expect(ledger.balance("a")).toBe(15);
  });
});
