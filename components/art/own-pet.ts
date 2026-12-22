"use client";

/**
 * 「画里换成自家的」：在抠图模块（components/pet-cutout）之上多记两件事。
 * 1. 正在处理：换页后还能看到进度；
 * 2. 这张图是谁的：首页、起盘页随便坐谁都行，结果页和分享卡讲的是某一只，名字对得上才换。
 * 名字只写在本机 localStorage。照片和抠出的图都不从这里上传。
 */
import { useSyncExternalStore } from "react";
import { makePetCutout, removePetCutout, usePetCutout, type PetCutout } from "../pet-cutout";

export type { PetCutout } from "../pet-cutout";

const KEY = "maoxiang.own-pet.v1";

let names: Record<string, string> | null = null;
const busy = new Map<string, number>();
const listeners = new Set<() => void>();

function emit() {
  for (const f of listeners) f();
}
function subscribe(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

function readNames(): Record<string, string> {
  if (names) return names;
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as unknown;
    names = saved && typeof saved === "object" && !Array.isArray(saved) ? (saved as Record<string, string>) : {};
  } catch {
    names = {};
  }
  return names;
}

/** 记下这张图是谁的；null 表示还不知道（刚选了照片，名字还没填） */
export function nameOwnPet(species: string, name: string | null): void {
  const next = { ...readNames() };
  if (name === null) delete next[species];
  else next[species] = name;
  names = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // 存不下就只在本次打开里有效
  }
  emit();
}

const isBusy = (species: string) => (busy.get(species) ?? 0) > 0;

/** 用这张照片换掉画里默认的那只。不抛异常；换不成时返回 null，画里照旧 */
export async function swapPet(species: string, photo: Blob, name: string | null = null): Promise<PetCutout | null> {
  busy.set(species, (busy.get(species) ?? 0) + 1);
  nameOwnPet(species, name);
  try {
    return await makePetCutout(species, photo);
  } finally {
    busy.set(species, busy.get(species)! - 1);
    emit();
  }
}

/** 换回默认的，并删掉本机存的那张 */
export async function restorePet(species: string): Promise<void> {
  nameOwnPet(species, null);
  await removePetCutout(species);
}

export function useSwapping(species: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => isBusy(species),
    () => false,
  );
}

/** 本机存着的自家那张。给了 name 就只在是同一只时返回；这时新照片还在处理，旧图不算数 */
export function useOwnPet(species: string, name?: string): PetCutout | null {
  const cutout = usePetCutout(species);
  const matches = useSyncExternalStore(
    subscribe,
    () => name === undefined || (!isBusy(species) && readNames()[species] === name),
    () => false,
  );
  return matches ? cutout : null;
}
