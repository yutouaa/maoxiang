// 首页上的测试入口。物种有题库才出现。
import Link from "next/link";
import Clauses from "@/components/ui/Clauses";
import { loadPortraits } from "@/lib/portraits";
import { loadQuiz } from "@/lib/quiz/load";

export default function QuizEntry({ species }: { species: string[] }) {
  return species.map((id) => {
    const quiz = loadQuiz(id);
    if (!quiz) return null;
    const faces = loadPortraits(id)?.faces ?? [];
    return (
      <Link key={id} href={`/${id}/quiz`} className="entry-card frame card-hover scroll-reveal">
        <span className="min-w-0 flex-1">
          <span className="font-song block text-item text-balance text-paper">{quiz.copy.homeEntry}</span>
          <span className="mt-1.5 block text-paper-dim">
            <Clauses text={quiz.copy.homeNote} />
          </span>
        </span>
        {faces.length > 0 && (
          <span aria-hidden="true" className="flex shrink-0">
            {faces.map((f) => (
              // eslint-disable-next-line @next/next/no-img-element -- 已裁好的小图，不走图片优化
              <img key={f.src} src={f.src} alt="" width={f.width} height={f.height} loading="lazy" className="size-14 rounded-full border-2 border-gilt last:-ml-3 xl:size-18" />
            ))}
          </span>
        )}
      </Link>
    );
  });
}
