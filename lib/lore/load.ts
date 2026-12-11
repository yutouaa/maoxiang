import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { buildLore, type LoreSourceFile } from "./build";
import { readLoreConfig } from "./config";
import { tryGetSpeciesPack } from "../species";
import { LoreLoadError } from "./errors";
import type { LoreConfig, LoreLoadResult, LoreVocab } from "./types";

/** 条目文件命名约定：03-条目-<书名>.json，每个物种目录下可以有多个。 */
export const ENTRY_FILE_PATTERN = /^03-条目-.+\.json$/;
export const SCHEMA_FILE = "schema.json";
export const VOCAB_FILE = "04-特征词表.json";

const SPECIES_ID = /^[a-z0-9_][a-z0-9_-]*$/;

export function assertSpeciesId(species: string): void {
  if (!SPECIES_ID.test(species)) throw new LoreLoadError([`物种编号不合法：${species}`]);
}

/**
 * species/<id> 的绝对路径。
 * 没给 root 时先问物种注册表（它认得带下划线前缀的测试桩目录，例如 _fixture-dog）；
 * 注册表里没有，或显式给了 root（测试用），就按目录名找：先 <id>，再 _<id>，都没有则回到 <id>（目录不存在表示没有数据）。
 */
export function resolveSpeciesDir(species: string, root?: string): string {
  assertSpeciesId(species);
  if (root === undefined) {
    const pack = tryGetSpeciesPack(species);
    if (pack) return pack.dir;
  }
  const base = path.join(root ?? process.cwd(), "species");
  const plain = path.join(base, species);
  if (existsSync(plain)) return plain;
  const fixture = path.join(base, `_${species}`);
  return existsSync(fixture) ? fixture : plain;
}

/** species/<id>/lore 的绝对路径。 */
export function resolveLoreDir(species: string, root?: string): string {
  return path.join(resolveSpeciesDir(species, root), "lore");
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    throw new LoreLoadError([`${path.basename(file)} 读取或解析失败：${(err as Error).message}`]);
  }
}

export interface LoadLoreFromDirOptions {
  species: string;
  dir: string;
  config?: LoreConfig;
}

/**
 * 从物种目录加载古籍。目录不存在表示该物种暂时没有古籍，返回空索引，
 * 解读会自动退化成只有推演；目录存在却缺 schema.json 或数据有问题则报错。
 */
export function loadLoreFromDir(options: LoadLoreFromDirOptions): LoreLoadResult {
  const { species, dir } = options;
  assertSpeciesId(species);
  const config = options.config ?? readLoreConfig();

  const names = existsSync(dir)
    ? readdirSync(dir)
        .filter((n) => ENTRY_FILE_PATTERN.test(n))
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    : [];

  const schemaPath = path.join(dir, SCHEMA_FILE);
  if (names.length > 0 && !existsSync(schemaPath)) {
    throw new LoreLoadError([`${dir} 里有条目文件，但缺少 ${SCHEMA_FILE}`]);
  }

  const files: LoreSourceFile[] = names.map((name) => {
    const data = readJson(path.join(dir, name));
    if (!Array.isArray(data)) throw new LoreLoadError([`${name} 应为条目数组`]);
    return { name, entries: data };
  });

  const vocabPath = path.join(dir, VOCAB_FILE);
  const vocab = existsSync(vocabPath) ? (readJson(vocabPath) as LoreVocab) : undefined;
  const schema = names.length > 0 ? (readJson(schemaPath) as object) : {};

  return buildLore({ species, files, schema, vocab, config });
}

const cache = new Map<string, LoreLoadResult>();

/** 按物种加载并缓存（同一进程内只读一次）。服务端与静态生成都走这里。 */
export function loadLore(
  species: string,
  options: { root?: string; config?: LoreConfig } = {},
): LoreLoadResult {
  const config = options.config ?? readLoreConfig();
  const dir = resolveLoreDir(species, options.root);
  const key = `${dir}|${config.showUndecided}`;
  let result = cache.get(key);
  if (!result) {
    result = loadLoreFromDir({ species, dir, config });
    cache.set(key, result);
  }
  return result;
}

export function clearLoreCache(): void {
  cache.clear();
}
