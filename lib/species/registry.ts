import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { ContractError } from "@/lib/contracts";
import { PACK_PARTS, packFileSchema, type PackPartName, type SpeciesPack } from "./pack";
import type { z } from "zod";

/**
 * 物种注册表：扫描 species/*\/pack.json 自动发现，加物种只需新增目录和数据，不改代码。
 * - 目录名以 _ 开头的是测试桩（如 _fixture-dog），只有 includeFixtures 为真时才加载，目录名是 _ 加 id；
 * - pack.json 里 enabled 为 false 的物种视为不存在；
 * - 业务代码只通过 getSpeciesPack(species) 取数据，不写物种字面量。
 */

export interface SpeciesRegistryOptions {
  /** species 目录；缺省为环境变量 SPECIES_DIR，再缺省为 <cwd>/species。 */
  dir?: string;
  /** 是否加载 _ 开头的测试桩；缺省看环境变量 SPECIES_INCLUDE_FIXTURES=1。 */
  includeFixtures?: boolean;
}

export class UnknownSpeciesError extends ContractError {
  constructor(species: string) {
    super("unknown_species", "没有这个物种");
    this.name = "UnknownSpeciesError";
    this.species = species;
  }
  readonly species: string;
}

export interface SpeciesRegistry {
  list(): SpeciesPack[];
  get(id: string): SpeciesPack | undefined;
  require(id: string): SpeciesPack;
}

/** 深冻结：缓存里的解析结果是各请求共用的同一个对象，谁想就地修改就让它当场报错，而不是悄悄污染下一个请求。 */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

function buildPack(dir: string, file: ReturnType<typeof packFileSchema.parse>): SpeciesPack {
  const jsonCache = new Map<string, unknown>();
  // 校验后的结果：先按 schema、再按完整路径存。放在这里（与 jsonCache 同层）而不是模块级，
  // 所以注册表一重建（测试里 resetSpeciesRegistry）就整个丢掉，不会读到上一轮同一目录的旧结果。
  const parsedCache = new WeakMap<object, Map<string, unknown>>();
  const fileCache = new Map<string, boolean>();
  const resolve = (...segments: string[]): string => {
    const full = path.resolve(dir, ...segments);
    const rel = path.relative(dir, full);
    if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("路径越出了物种目录");
    return full;
  };
  const parts = Object.fromEntries(
    (Object.keys(PACK_PARTS) as PackPartName[]).map((k) => [k, existsSync(path.join(dir, PACK_PARTS[k]))]),
  ) as Record<PackPartName, boolean>;

  return {
    ...file,
    dir,
    parts,
    resolve,
    readJson<T>(relPath: string, schema?: z.ZodType<T>): T {
      const full = resolve(relPath);
      let value = jsonCache.get(full);
      if (value === undefined) {
        value = JSON.parse(readFileSync(/*turbopackIgnore: true*/ full, "utf8")) as unknown;
        jsonCache.set(full, value);
      }
      if (!schema) return value as T;
      // 校验是纯计算，同一份数据同一个 schema 的结果不会变：只做一次，之后每次请求直接拿（失败不缓存，下次照样抛）
      let byPath = parsedCache.get(schema);
      if (!byPath) parsedCache.set(schema, (byPath = new Map()));
      if (byPath.has(full)) return byPath.get(full) as T;
      const parsed = deepFreeze(schema.parse(value));
      byPath.set(full, parsed);
      return parsed;
    },
    hasFile(relPath: string): boolean {
      const full = resolve(relPath);
      let found = fileCache.get(full);
      if (found === undefined) {
        found = existsSync(/*turbopackIgnore: true*/ full);
        fileCache.set(full, found);
      }
      return found;
    },
    lifeStageForMonths(ageMonths: number) {
      let current = file.lifeStages[0];
      for (const s of file.lifeStages) if (ageMonths >= s.fromMonths) current = s;
      return current;
    },
  };
}

export function createSpeciesRegistry(opts: SpeciesRegistryOptions = {}): SpeciesRegistry {
  const root = opts.dir ?? process.env.SPECIES_DIR ?? path.join(process.cwd(), "species");
  const includeFixtures = opts.includeFixtures ?? process.env.SPECIES_INCLUDE_FIXTURES === "1";
  const packs = new Map<string, SpeciesPack>();

  // 物种目录是运行时数据（加物种不改代码），不是要被打包追踪的源文件，所以显式告诉 Turbopack 别追踪
  for (const entry of readdirSync(/*turbopackIgnore: true*/ root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const isFixture = entry.name.startsWith("_");
    if (isFixture && !includeFixtures) continue;
    const dir = path.join(/*turbopackIgnore: true*/ root, entry.name);
    const packPath = path.join(/*turbopackIgnore: true*/ dir, "pack.json");
    if (!existsSync(packPath)) continue;

    const parsed = packFileSchema.safeParse(JSON.parse(readFileSync(/*turbopackIgnore: true*/ packPath, "utf8")));
    if (!parsed.success) {
      throw new Error(`species/${entry.name}/pack.json 不合法：${parsed.error.issues[0]?.message ?? "未知"}`);
    }
    const expectedDir = isFixture ? `_${parsed.data.id}` : parsed.data.id;
    if (entry.name !== expectedDir) {
      throw new Error(`species/${entry.name}/pack.json 的 id（${parsed.data.id}）与目录名不一致，应为 ${expectedDir}`);
    }
    if (!parsed.data.enabled) continue;
    if (packs.has(parsed.data.id)) throw new Error(`物种 ${parsed.data.id} 重复`);
    packs.set(parsed.data.id, buildPack(dir, parsed.data));
  }

  return {
    list: () => [...packs.values()].sort((a, b) => a.id.localeCompare(b.id)),
    get: (id) => packs.get(id),
    require(id) {
      const pack = packs.get(id);
      if (!pack) throw new UnknownSpeciesError(id);
      return pack;
    },
  };
}

let defaultRegistry: SpeciesRegistry | undefined;

function registry(): SpeciesRegistry {
  return (defaultRegistry ??= createSpeciesRegistry());
}

/** 测试用：丢弃默认注册表，下次访问按当前环境变量重建。 */
export function resetSpeciesRegistry(): void {
  defaultRegistry = undefined;
}

/** 取物种包；不存在或未启用抛 UnknownSpeciesError（code 为 unknown_species，HTTP 404）。 */
export function getSpeciesPack(species: string): SpeciesPack {
  return registry().require(species);
}

export function tryGetSpeciesPack(species: string): SpeciesPack | undefined {
  return registry().get(species);
}

export function isKnownSpecies(species: string): boolean {
  return registry().get(species) !== undefined;
}

export function listSpecies(): SpeciesPack[] {
  return registry().list();
}
