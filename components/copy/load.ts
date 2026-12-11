import { listSpecies, tryGetSpeciesPack } from "@/lib/species";
import { copySchema, type SpeciesCopy } from "./schema";

/**
 * 服务端取 species/<id>/copy.json（经 lib/species 的物种包，带缓存与校验）。
 * 只能在服务端组件、generateStaticParams、generateMetadata 里调用；客户端组件通过 props 拿文案。
 */

/** 列出启用且带文案的物种 id */
export function listCopySpecies(): string[] {
  return listSpecies()
    .filter((p) => p.parts.copy)
    .map((p) => p.id);
}

/** 取文案；物种不存在、未启用或没有 copy.json 时返回 null（页面据此 notFound） */
export function loadCopy(id: string): SpeciesCopy | null {
  const pack = tryGetSpeciesPack(id);
  if (!pack || !pack.parts.copy) return null;
  return pack.readJson("copy.json", copySchema);
}
