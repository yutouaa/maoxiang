// 首页上的测试入口。物种有题库才出现。
import Link from "next/link";
import { loadPortraits } from "@/lib/portraits";
import { loadQuiz } from "@/lib/quiz/load";

export default function QuizEntry({ species }: { species: string[] }) {
  return species.map((id) => {
    const quiz = loadQuiz(id);
    if (!quiz) return null;
    const faces = loadPortraits(id)?.faces ?? [];
    return (
      <Link key={id} href={`/${id}/quiz`} className="frame card-hover scroll-reveal mt-6 flex items-center gap-5 px-6 py-6 sm:gap-7 sm:px-9">
        {faces.length > 0 && (
          <span aria-hidden="true" className="flex shrink-0 gap-2.5">
            {faces.map((f) => (
              // eslint-disable-next-line @next/next/no-img-element -- 已裁好的小图，不走图片优化
              <img key={f.src} src={f.src} alt="" width={f.width} height={f.height} loading="lazy" className="size-14 rounded-full border-2 border-gilt sm:size-20" />
            ))}
          </span>
        )}
        <span className="min-w-0">
          <span className="font-song block text-lg leading-8 font-semibold tracking-[0.06em] text-paper sm:text-xl">{quiz.copy.homeEntry}</span>
          <span className="mt-1 block text-[0.9375rem] leading-7 text-paper-dim">{quiz.copy.homeNote}</span>
        </span>
      </Link>
    );
  });
}
