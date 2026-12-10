import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

/**
 * 内容安全策略：浏览器端请求只能到本域名（总则 5：不引入外域资源）。
 * connect-src、img-src、font-src 全部限定为 self，由浏览器兜底拦截外域请求。
 * script-src 需要 inline 以支持 Next 的水合脚本；开发模式另加 eval（热更新用）。
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // 含原生依赖或 wasm 的包不进打包，运行时直接 require
  serverExternalPackages: ["sharp", "@resvg/resvg-js"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
