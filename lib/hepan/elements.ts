// 五行生克。ELEMENTS 的顺序（木火土金水）就是相生的顺序：下一个是我生的，隔一个是我克的。
import { ELEMENTS, type Element } from "@/lib/contracts";

const step = (from: Element, to: Element) => (ELEMENTS.indexOf(to) - ELEMENTS.indexOf(from) + ELEMENTS.length) % ELEMENTS.length;

export const generates = (a: Element, b: Element) => step(a, b) === 1;
export const overcomes = (a: Element, b: Element) => step(a, b) === 2;
