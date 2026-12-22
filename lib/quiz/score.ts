// 计分：纯函数，浏览器与服务端共用，同样的答案永远得同样的结果。
// 每个维度的题数是单数（schema 保证），所以不会出现平手。
import type { Quiz, QuizAnswer, QuizAxisScore, QuizResult } from "./types";

export function isCompleteAnswers(quiz: Quiz, answers: unknown): answers is QuizAnswer[] {
  return Array.isArray(answers) && answers.length === quiz.questions.length && answers.every((a) => a === 0 || a === 1);
}

export function scoreQuiz(quiz: Quiz, answers: readonly QuizAnswer[]): QuizResult {
  if (!isCompleteAnswers(quiz, answers)) throw new Error("答案不完整");
  const axes: QuizAxisScore[] = quiz.axes.map((axis) => {
    const counts: [number, number] = [0, 0];
    quiz.questions.forEach((q, i) => {
      if (q.axis === axis.key) counts[answers[i]]++;
    });
    return { axis, counts, letter: axis.letters[counts[0] > counts[1] ? 0 : 1] };
  });
  const code = axes.map((a) => a.letter).join("");
  const type = quiz.types[code];
  if (!type) throw new Error(`题库缺少类型 ${code}`);
  const tagged = axes.find((a) => a.axis.tags);
  const side = tagged && tagged.letter !== tagged.axis.letters[0] ? 1 : 0;
  const tag = tagged?.axis.tags?.[side] ?? null;
  return { code, title: type.title, comment: type.comment, tag, side, axes };
}
