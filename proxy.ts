import { NextResponse, type NextRequest } from "next/server";
import { REQUEST_ID_HEADER, requestIdFrom } from "@/lib/platform/request-id";

/**
 * 请求 id：给每个进来的请求配一个 id。
 * - 写进转发给路由与页面的请求头：路由外壳（lib/platform/route.ts）据此给整次处理的日志打上 requestId；
 * - 写进响应头 `x-request-id`：用户或前端把它报上来，就能在日志里找到那一次请求。
 * 请求自带的 id 只在格式安全时沿用（见 lib/platform/request-id.ts），否则换成新的。
 *
 * 这个文件只管请求 id。以后要在这里加别的逻辑（比如登录态的乐观检查），保留这几行并让两件事共用同一个 NextResponse。
 */
export function proxy(request: NextRequest) {
  const requestId = requestIdFrom(request.headers);
  const headers = new Headers(request.headers);
  headers.set(REQUEST_ID_HEADER, requestId);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

export const config = {
  // 静态资源不需要请求 id：打包产物、图片优化、标题字体、画卷与织物、默认照片、抠图运行时、站点图标。
  // tests/observability-request-id.test.ts 要求 matcher 恰好一项，所以排除项都写进同一个正则
  matcher: ["/((?!_next/static|_next/image|fonts/|art/|pets/|pet-cutout/|favicon\\.ico|icon\\.svg).*)"],
};
