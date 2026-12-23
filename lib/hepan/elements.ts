// 五行生克。ELEMENTS 的顺序（木火土金水）就是相生的顺序：下一个是我生的，隔一个是我克的。
// 这里不从 lib/contracts 取值：浏览器也用本文件，带上它就把 zod 打进首包了。顺序由单元测试对着契约核对。
import type { Element } from "@/lib/contracts";

export const ELEMENT_CYCLE: readonly Element[] = ["木", "火", "土", "金", "水"];

const step = (from: Element, to: Element) => (ELEMENT_CYCLE.indexOf(to) - ELEMENT_CYCLE.indexOf(from) + 5) % 5;

export const generates = (a: Element, b: Element) => step(a, b) === 1;
export const overcomes = (a: Element, b: Element) => step(a, b) === 2;
