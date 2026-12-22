// 首页上的测试入口。物种有题库才出现。
import Link from "next/link";
import { loadQuizArt } from "@/lib/quiz/art";
import { loadQuiz } from "@/lib/quiz/load";
import "./quiz.css";

export default function QuizEntry({ species }: { species: string[] }) {
  return species.map((id) => {
    const quiz = loadQuiz(id);
    if (!quiz) return null;
    const art = loadQuizArt(quiz);
    return (
      <Link key={id} href={`/${id}/quiz`} className="quiz-entry mx-auto mt-5 flex w-fit max-w-sm items-center gap-4 py-3 pr-5 pl-4 text-left">
        {art && (
          <span aria-hidden="true" className="flex shrink-0 -space-x-3">
            {/* eslint-disable @next/next/no-img-element -- 内联 SVG，不走图片优化 */}
            <img src={art[1]} alt="" width={52} height={52} className="rounded-full border-2 border-[#c9a44c]" />
            <img src={art[0]} alt="" width={52} height={52} className="rounded-full border-2 border-[#c9a44c]" />
            {/* eslint-enable @next/next/no-img-element */}
          </span>
        )}
        <span className="min-w-0">
          <span className="block text-base font-black leading-7 tracking-[0.04em] text-[#f0d792]">{quiz.copy.homeEntry}</span>
          <span className="mt-0.5 block text-sm leading-6">{quiz.copy.homeNote}</span>
        </span>
      </Link>
    );
  });
}
