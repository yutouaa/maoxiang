import { AsyncLocalStorage } from "node:async_hooks";

/**
 * 请求上下文：用 AsyncLocalStorage 把请求 id 带到这次请求触发的所有代码里，
 * 日志器据此在每一行日志上自动附上 `requestId`，不必把 id 一层层往下传。
 *
 * 存储对象挂在 globalThis 上：生产构建会把同一个模块打进多个 chunk（路由、instrumentation 各一份），
 * 模块级的 AsyncLocalStorage 会变成互不相通的几个，日志器读不到路由写进去的值。运行时单例（runtime.ts）同理。
 */

export interface RequestContext {
  requestId: string;
}

const GLOBAL_KEY = Symbol.for("maoxiang.requestContext");
type GlobalWithContext = typeof globalThis & { [GLOBAL_KEY]?: AsyncLocalStorage<RequestContext> };

function storage(): AsyncLocalStorage<RequestContext> {
  const g = globalThis as GlobalWithContext;
  return (g[GLOBAL_KEY] ??= new AsyncLocalStorage<RequestContext>());
}

export function runWithRequest<T>(ctx: RequestContext, fn: () => T): T {
  return storage().run(ctx, fn);
}

export function currentRequestId(): string | undefined {
  return storage().getStore()?.requestId;
}

/**
 * 把函数绑到「此刻」的请求上下文：之后无论谁、在哪个调用栈里调它，都在这个上下文里执行。
 * 流式响应的 pull、cancel 是由读取方（HTTP 服务器）驱动的，不绑的话读不到请求 id。
 */
export function bindRequestContext<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ctx = storage().getStore();
  if (!ctx) return fn;
  return (...args) => storage().run(ctx, () => fn(...args));
}
