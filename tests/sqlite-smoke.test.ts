import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";

// 落库用 Node 内置的 node:sqlite（无原生依赖，Windows 上不需要编译工具）。
// 本测试在 CI 的 Windows 与 Ubuntu 作业上各跑一遍，作为 T1-4 定型前的验证。
describe("node:sqlite 可用性", () => {
  it("内存库可建表、写入、读取", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT NOT NULL)");
    db.prepare("INSERT INTO t (v) VALUES (?)").run("毛");
    const row = db.prepare("SELECT v FROM t WHERE id = ?").get(1) as { v: string };
    expect(row.v).toBe("毛");
    db.close();
  });
});
