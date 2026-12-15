import { jsonResponse } from "./http";
import { createLogger, type Logger } from "./log";
import { runWithRequest } from "./request-context";
import { REQUEST_ID_HEADER, requestIdFrom } from "./request-id";
import { getRuntime, type Runtime } from "./runtime";

/**
 * 健康检查：GET /api/health。给负载均衡、进程守护、容器探针和人手动 curl 用。
 *
 * - 200：运行时已装配（配置合法）、存储能读写；
 * - 503：任何一项不通过。响应体只有各项的「ok / fail」，细节写日志（带同一个请求 id），不对外泄露。
 * 不调模型、不查额度、不计入限流：探针可以高频访问。响应体里没有版本、路径、模型与密钥信息。
 */

export interface HealthBody {
  status: "ok" | "error";
  time: string;
  uptimeSeconds: number;
  checks: { runtime: "ok" | "fail"; database?: "ok" | "fail" };
}

export interface HealthDeps {
  getRuntime?: () => Runtime;
  log?: Logger;
  now?: () => Date;
  uptimeSeconds?: () => number;
}

export function healthResponse(req: Request, deps: HealthDeps = {}): Response {
  const requestId = requestIdFrom(req.headers);
  const now = deps.now ?? (() => new Date());
  const uptime = deps.uptimeSeconds ?? (() => Math.floor(process.uptime()));
  return runWithRequest({ requestId }, () => {
    let body: HealthBody;
    try {
      const rt = (deps.getRuntime ?? getRuntime)();
      const h = rt.health();
      body = { status: h.ok ? "ok" : "error", time: now().toISOString(), uptimeSeconds: uptime(), checks: { runtime: "ok", ...h.checks } };
    } catch (e) {
      // 运行时起不来（配置不合法、库打不开）。getRuntime 抛出时没有可用的日志器，用默认的
      (deps.log ?? createLogger()).error("health.runtime_failed", { reason: e instanceof Error ? e.name : "unknown" });
      body = { status: "error", time: now().toISOString(), uptimeSeconds: uptime(), checks: { runtime: "fail" } };
    }
    return jsonResponse(body, body.status === "ok" ? 200 : 503, { [REQUEST_ID_HEADER]: requestId });
  });
}
