import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { copySchema, type SpeciesCopy } from "./schema";

/**
 * 服务端读取 species/<id>/copy.json（只能在服务端组件、generateStaticParams、generateMetadata 里调用；
 * 客户端组件通过 props 拿文案）。物种清单以后由 T1 的注册表接管，这里只负责文案。
 */
const SPECIES_DIR = path.join(process.cwd(), "species");
const ID_RE = /^[a-z0-9][a-z0-9-]*$/;

const cache = new Map<string, SpeciesCopy>();

/** 列出有文案的物种 id；下划线开头的测试桩（如狗桩）不列 */
export function listCopySpecies(): string[] {
  if (!existsSync(SPECIES_DIR)) return [];
  return readdirSync(SPECIES_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory() && ID_RE.test(e.name) && existsSync(path.join(SPECIES_DIR, e.name, "copy.json")))
    .map((e) => e.name)
    .sort();
}

/** 取文案；id 不合法或文件不存在返回 null（页面据此 notFound） */
export function loadCopy(id: string): SpeciesCopy | null {
  if (!ID_RE.test(id)) return null;
  const hit = cache.get(id);
  if (hit) return hit;
  const file = path.join(SPECIES_DIR, id, "copy.json");
  if (!existsSync(file)) return null;
  const copy = copySchema.parse(JSON.parse(readFileSync(file, "utf8")));
  if (process.env.NODE_ENV === "production") cache.set(id, copy);
  return copy;
}
