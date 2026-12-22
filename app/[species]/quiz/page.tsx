import type { Metadata, ResolvingMetadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { loadCopy } from "@/components/copy/load";
import QuizFlow from "@/components/quiz/QuizFlow";
import { buildBrandShareMetadata } from "@/lib/card/brand-meta";
import { resolveOrigin } from "@/lib/card/origin";
import { loadQuizArt } from "@/lib/quiz/art";
import { quizRequiresLogin } from "@/lib/quiz/config";
import { loadQuiz } from "@/lib/quiz/load";

type Props = { params: Promise<{ species: string }> };

/** 认定书上的二维码指向这一页，所以带上分享预览图 */
export async function generateMetadata({ params }: Props, parent: ResolvingMetadata): Promise<Metadata> {
  const quiz = loadQuiz((await params).species);
  if (!quiz) return {};
  const { openGraph } = await parent;
  const { title, description } = quiz.copy;
  return {
    ...buildBrandShareMetadata({ origin: resolveOrigin(await headers()), title, description, siteName: openGraph?.siteName, locale: openGraph?.locale }),
    title,
    description,
  };
}

/** 趣味人格测试页。物种没有题库（quiz.json）就没有这个页面。 */
export default async function QuizPage({ params }: Props) {
  const { species } = await params;
  const copy = loadCopy(species);
  const quiz = loadQuiz(species);
  if (!copy || !quiz) notFound();

  return (
    <QuizFlow
      quiz={quiz}
      art={loadQuizArt(quiz)}
      photoCopy={copy.input.photo}
      photoErrors={copy.input.photoErrors}
      requireLogin={quizRequiresLogin()}
      loginHref="/account"
      chartHref={`/${species}`}
    />
  );
}
