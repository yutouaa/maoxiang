/**
 * 服务启动时跑一次：装配运行时（读配置、开库、做迁移）。
 * 配置不合法或库打不开时在这里直接失败并给出清晰提示（只写变量名，不回显值），
 * 而不是等到第一个请求才出错。构建（next build）不会调用它。
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { getRuntime } = await import("./lib/platform/runtime");
  getRuntime();
}
