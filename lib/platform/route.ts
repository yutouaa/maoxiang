import { isContractError } from "@/lib/contracts";
import { createErrorReporter, type ErrorReporter } from "./error-report";
import { errorResponse } from "./http";
import { createLogger, nullLogger, type Logger } from "./log";
import { runWithRequest } from "./request-context";
import { REQUEST_ID_HEADER, requestIdFrom } from "./request-id";
import { getRuntime, type Runtime } from "./runtime";

/** 运行时起不来（配置不合法）时的兜底上报：只写日志。 */
let fallbackReporter: ErrorReporter | undefined;
const fallback = (): ErrorReporter => (fallbackReporter ??= createErrorReporter({ log: createLogger() }));

function pathnameOf(req: Request): string | undefined {
  try {
    return new URL(req.url).pathname;
  } catch {
    return undefined;
  }
}

/** 响应头里补上请求 id（proxy.ts 通常已经加过；直接调路由、或 proxy 没覆盖到时由这里兜底）。 */
function withRequestId(res: Response, requestId: string): Response {
  if (!res.headers.has(REQUEST_ID_HEADER)) {
    try {
      res.headers.set(REQUEST_ID_HEADER, requestId);
    } catch {
      // 不可变的响应头（转发来的响应）：proxy 那一层已经设过
    }
  }
  return res;
}

/**
 * 路由的统一外壳：
 * - 取运行时（配置不合法时也走统一错误响应，而不是裸 500）；
 * - 整个处理过程在请求上下文里执行，期间所有日志自动带 requestId；
 * - 业务里抛出的任何异常都翻成约定的错误体；契约内的业务错误（400、404、429……）照常返回，
 *   其余未预期的异常经错误上报（日志，配置了地址时外发）。
 */
export async function handle(req: Request, fn: (rt: Runtime) => Promise<Response> | Response): Promise<Response> {
  const requestId = requestIdFrom(req.headers);
  return runWithRequest({ requestId }, async () => {
    let log: Logger = nullLogger;
    let reporter: ErrorReporter | undefined;
    try {
      const rt = getRuntime();
      log = rt.log;
      reporter = rt.errors;
      return withRequestId(await fn(rt), requestId);
    } catch (e) {
      const errors = reporter ?? fallback();
      const onUnexpected = isContractError(e) ? undefined : (u: unknown) => void errors.report(u, { source: "route", method: req.method, path: pathnameOf(req) });
      return withRequestId(errorResponse(e, log, onUnexpected), requestId);
    }
  });
}
