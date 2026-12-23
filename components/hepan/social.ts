// 测过猫格的那几位，社交维度落在哪一端：只记在本机，合盘的「相处」一句用得上。
const KEY = "maoxiang.quiz-social.v1";
const MAX_KEPT = 20;

export type SocialSide = 0 | 1;

function readAll(): [string, SocialSide][] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(saved) ? (saved as [string, SocialSide][]).filter((row) => Array.isArray(row) && typeof row[0] === "string" && (row[1] === 0 || row[1] === 1)) : [];
  } catch {
    return [];
  }
}

const keyOf = (species: string, name: string) => `${species}\n${name}`;

export function saveSocialSide(species: string, name: string, side: SocialSide): void {
  const key = keyOf(species, name);
  try {
    window.localStorage.setItem(KEY, JSON.stringify([[key, side], ...readAll().filter(([k]) => k !== key)].slice(0, MAX_KEPT)));
  } catch {
    // 存不下就不带「相处」一句
  }
}

export function readSocialSide(species: string, name: string): SocialSide | null {
  return readAll().find(([k]) => k === keyOf(species, name))?.[1] ?? null;
}
