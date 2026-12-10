import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

describe("仓库卫生", () => {
  it("只有 .env.example 被 git 跟踪，.env.local 不被跟踪", () => {
    const tracked = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
      .split("\0")
      .filter(Boolean);
    const envFiles = tracked.filter((f) => path.posix.basename(f).startsWith(".env"));
    expect(envFiles).toEqual([".env.example"]);
  });

  it(".env.example 里没有真实密钥", () => {
    const text = readFileSync(path.join(root, ".env.example"), "utf8");
    expect(text).not.toMatch(/sk-[A-Za-z0-9_-]{20,}/);
  });

  it("古籍数据文件校验和与 SHA256SUMS 一致（Windows 检出也不得被换行转换改动）", () => {
    const dir = path.join(root, "species", "cat", "lore");
    const sums = readFileSync(path.join(dir, "SHA256SUMS"), "utf8")
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const m = /^([0-9a-f]{64})\s+\*?(.+)$/.exec(line);
        if (!m) throw new Error(`SHA256SUMS 行格式不对：${line}`);
        return { hash: m[1], file: m[2].trim() };
      });
    expect(sums.length).toBeGreaterThanOrEqual(4);
    for (const { hash, file } of sums) {
      const full = path.join(dir, file);
      expect(existsSync(full), `${file} 不存在`).toBe(true);
      const actual = createHash("sha256").update(readFileSync(full)).digest("hex");
      expect(actual, `${file} 校验和不一致`).toBe(hash);
    }
  });
});
