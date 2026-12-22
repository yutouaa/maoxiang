import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { findRedlines, parseRedline } from "@/lib/reading/redline";
import { loadQuiz } from "@/lib/quiz/load";
import { quizSchema } from "@/lib/quiz/schema";
import { isCompleteAnswers, scoreQuiz } from "@/lib/quiz/score";
import type { QuizAnswer } from "@/lib/quiz/types";

const quiz = loadQuiz("cat")!;
const allAnswers = (n: number): QuizAnswer[][] =>
  Array.from({ length: 2 ** n }, (_, mask) => Array.from({ length: n }, (_, i) => ((mask >> i) & 1) as QuizAnswer));

describe("计分", () => {
  test("12 题的全部答法里，16 型每型恰好出现一样多次，没有平手", () => {
    const seen = new Map<string, number>();
    for (const answers of allAnswers(quiz.questions.length)) {
      const r = scoreQuiz(quiz, answers);
      seen.set(r.code, (seen.get(r.code) ?? 0) + 1);
    }
    expect(quiz.questions).toHaveLength(12);
    expect(seen.size).toBe(16);
    expect(new Set(seen.values())).toEqual(new Set([256]));
  });

  test("全选第一项、全选第二项", () => {
    expect(scoreQuiz(quiz, Array(12).fill(0))).toMatchObject({ code: "ESTJ", tag: "e 猫", title: "巡宅总管" });
    expect(scoreQuiz(quiz, Array(12).fill(1))).toMatchObject({ code: "INFP", tag: "i 猫", title: "梦里诗人" });
  });

  test("答案不完整或取值不对就拒绝", () => {
    for (const bad of [Array(11).fill(0), Array(13).fill(0), [...Array(11).fill(0), 2], null, "000000000000"]) {
      expect(isCompleteAnswers(quiz, bad)).toBe(false);
    }
  });
});

describe("题库数据", () => {
  const raw = JSON.parse(readFileSync("species/cat/quiz.json", "utf8"));

  test("某一维题数是双数会被拒（否则会平手）", () => {
    const bad = structuredClone(raw);
    bad.questions.pop();
    expect(quizSchema.safeParse(bad).success).toBe(false);
  });

  test("缺一个类型会被拒", () => {
    const bad = structuredClone(raw);
    delete bad.types.INTP;
    expect(quizSchema.safeParse(bad).success).toBe(false);
  });

  test("题库里的每一句都不含红线词", () => {
    const redline = parseRedline(JSON.parse(readFileSync("species/cat/prompts/redline.json", "utf8")));
    const strings: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === "string") strings.push(v);
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(raw);
    expect(strings.flatMap((s) => findRedlines(s, redline).map((h) => `${h.term}：${s}`))).toEqual([]);
  });

  test("没有题库的物种返回 null", () => {
    expect(loadQuiz("nope")).toBeNull();
  });
});
