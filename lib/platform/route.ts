import { errorResponse } from "./http";
import { nullLogger, type Logger } from "./log";
import { getRuntime, type Runtime } from "./runtime";

/**
 * 路由的统一外壳：取运行时（配置不合法时也走统一错误响应，而不是裸 500），
 * 业务里抛出的任何异常都翻成约定的错误体。
 */
export async function handle(fn: (rt: Runtime) => Promise<Response> | Response): Promise<Response> {
  let log: Logger = nullLogger;
  try {
    const rt = getRuntime();
    log = rt.log;
    return await fn(rt);
  } catch (e) {
    return errorResponse(e, log);
  }
}
