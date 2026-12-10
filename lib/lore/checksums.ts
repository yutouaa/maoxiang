import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export const CHECKSUM_FILE = "SHA256SUMS";

export interface ChecksumMismatch {
  file: string;
  expected: string;
  actual: string | null;
}

/** 解析 SHA256SUMS（sha256sum 格式：「哈希  文件名」，兼容 CRLF 与二进制标记 *）。 */
export function parseChecksums(text: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (m) result.set(m[2], m[1].toLowerCase());
  }
  return result;
}

/**
 * 核对数据文件的校验和。数据一个字都不能改，换行转换也算改，
 * 所以按字节算哈希。返回不一致的文件，空数组表示全部一致。
 */
export function verifyLoreChecksums(dir: string): ChecksumMismatch[] {
  const sumsPath = path.join(dir, CHECKSUM_FILE);
  if (!existsSync(sumsPath)) return [];
  const expected = parseChecksums(readFileSync(sumsPath, "utf8"));
  const mismatches: ChecksumMismatch[] = [];
  for (const [file, hash] of expected) {
    const filePath = path.join(dir, file);
    if (!existsSync(filePath)) {
      mismatches.push({ file, expected: hash, actual: null });
      continue;
    }
    const actual = createHash("sha256").update(readFileSync(filePath)).digest("hex");
    if (actual !== hash) mismatches.push({ file, expected: hash, actual });
  }
  return mismatches;
}
