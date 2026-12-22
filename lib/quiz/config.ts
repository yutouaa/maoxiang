// 测试玩法的开关。缺省不要求登录：答题和认定书不调模型、不存数据，是拉新入口。
// 要改成「登录后才能领认定书」，设 QUIZ_REQUIRE_LOGIN=1。
export function quizRequiresLogin(env: Record<string, string | undefined> = process.env): boolean {
  return env.QUIZ_REQUIRE_LOGIN === "1";
}
