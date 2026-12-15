import { describe, expect, it } from "vitest";
import { blockingVulnerabilities, listVulnerabilities, parseAuditOutput } from "../scripts/check-audit.mjs";

const meta = (c: Record<string, number> = {}) => ({
  vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0, ...c },
  dependencies: { prod: 81, dev: 534, total: 673 },
});

const report = {
  auditReportVersion: 2,
  vulnerabilities: {
    glob: {
      name: "glob",
      severity: "moderate",
      isDirect: false,
      via: [{ source: 1, name: "glob", title: "Glob: 某问题", url: "https://github.com/advisories/GHSA-3g3m-2fjr-6pw4", severity: "moderate" }, "minimatch"],
      fixAvailable: true,
    },
    lodash: {
      name: "lodash",
      severity: "high",
      isDirect: true,
      via: [{ title: "原型污染", url: "https://github.com/advisories/GHSA-aaaa-bbbb-cccc" }],
      fixAvailable: { name: "lodash", version: "4.17.99", isSemVerMajor: false },
    },
    old: { name: "old", severity: "critical", isDirect: true, via: [{ title: "远程执行", url: "" }], fixAvailable: false },
  },
  metadata: meta({ moderate: 1, high: 1, critical: 1, total: 3 }),
};

describe("check-audit：解析 npm audit 输出", () => {
  it("正常输出得到报告；不是 JSON 或没有预期字段是错误", () => {
    expect(parseAuditOutput(JSON.stringify(report)).report).toBeDefined();
    expect(parseAuditOutput("").error).toMatch(/没有返回 JSON/);
    expect(parseAuditOutput("<html>403</html>").error).toMatch(/没有返回 JSON/);
    expect(parseAuditOutput(JSON.stringify({ foo: 1 })).error).toMatch(/格式/);
  });

  it("npm 自己报错（连不上仓库服务）时带出错误码与说明", () => {
    const out = parseAuditOutput(JSON.stringify({ error: { code: "ENOTFOUND", summary: "request to https://registry.npmjs.org/-/npm/v1/security/advisories/bulk failed", detail: "" } }));
    expect(out.error).toContain("ENOTFOUND");
    expect(out.error).toContain("registry.npmjs.org");
    expect(out.code).toBe("ENOTFOUND");
    // npm 10 连不上时：error 里是空串，原因在顶层 message
    const quiet = parseAuditOutput(JSON.stringify({ message: "request to http://registry.example.test/-/npm/v1/security/audits/quick failed, reason: connect ECONNREFUSED", error: { summary: "", detail: "" } }));
    expect(quiet.error).toContain("registry.example.test");
  });
});

describe("check-audit：整理与门槛", () => {
  it("按严重度从高到低排列，带公告号与修复情况", () => {
    const list = listVulnerabilities(report as never);
    expect(list.map((v) => v.name)).toEqual(["old", "lodash", "glob"]);
    expect(list[1]).toMatchObject({ direct: true, fix: "升级到 lodash@4.17.99", advisories: [{ id: "GHSA-aaaa-bbbb-cccc" }] });
    expect(list[2]).toMatchObject({ direct: false, fix: "可自动修复（npm audit fix）", through: ["minimatch"], advisories: [{ id: "GHSA-3g3m-2fjr-6pw4" }] });
    expect(list[0].fix).toBe("暂无修复");
  });

  it("门槛：默认 high 及以上拦截；moderate 只在调低门槛时拦截", () => {
    expect(blockingVulnerabilities(report as never).map((v) => v.name)).toEqual(["old", "lodash"]);
    expect(blockingVulnerabilities(report as never, "critical").map((v) => v.name)).toEqual(["old"]);
    expect(blockingVulnerabilities(report as never, "moderate").map((v) => v.name)).toEqual(["old", "lodash", "glob"]);
  });

  it("干净的报告不拦截", () => {
    expect(blockingVulnerabilities({ vulnerabilities: {}, metadata: meta() } as never)).toEqual([]);
  });
});
