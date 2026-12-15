import type { Instrumentation } from "next";

/**
 * 服务启动时跑一次：装配运行时（读配置、开库、做迁移）。
 * 配置不合法或库打不开时在这里直接失败并给出清晰提示（只写变量名，不回显值），
 * 而不是等到第一个请求才出错。构建（next build）不会调用它。
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getRuntime } = await import("./lib/platform/runtime");
  const rt = getRuntime();
  // 进程级未捕获异常也要留下一条报告（只旁观，不改变进程退出的默认行为）
  const { installProcessErrorHooks } = await import("./lib/platform/error-report");
  installProcessErrorHooks(rt.errors);
}

/**
 * Next 捕获到服务端错误时调用：页面渲染出错、Server Action 出错、proxy 出错，以及路由里没被外壳接住的异常。
 * （路由里的意外异常由 lib/platform/route.ts 的外壳统一翻成 500 并上报，不会重复走到这里。）
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { contextFromRequestError, createErrorReporter } = await import("./lib/platform/error-report");
  const { getRuntime } = await import("./lib/platform/runtime");
  const { createLogger } = await import("./lib/platform/log");
  let reporter;
  try {
    reporter = getRuntime().errors;
  } catch {
    // 运行时起不来：只写日志
    reporter = createErrorReporter({ log: createLogger() });
  }
  await reporter.report(err, contextFromRequestError(request, context));
};
