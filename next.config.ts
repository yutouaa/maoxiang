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

/**
 * 抠图推理线程（public/pet-cutout/）要编译 WebAssembly，需要 'wasm-unsafe-eval'。
 * 专用 worker 用的是它自己脚本响应上的策略，所以只放在这个目录上，页面的策略不放宽。
 */
const workerCsp = ["default-src 'self'", "script-src 'self' 'wasm-unsafe-eval'", "connect-src 'self'", "object-src 'none'"].join("; ");

/**
 * 画卷、织物、默认照片与站点图标：文件名固定（不带哈希），所以不能写 immutable。
 * 一天内不再核对；过了一天仍先用旧的、后台核对一次（再往后一周内都这样）。回访时少一串条件请求，
 * CSS 的 mask-image（cors 模式）与 <img>（no-cors）各占一个缓存条目，这样第二次请求也直接走磁盘缓存。
 * 代价：原位替换一张图，最长一天后才全部看到，所以换图要换新文件名（docs/art.md「换照片」）。
 */
const artCache = { key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" };

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // 结果页的分享预览（og:title、og:image）要写在 <head> 里，爬虫才读得到。
  // Next 默认只对名单里的爬虫（Google、Bing、Twitter、Slack 等）阻塞出 head，其余 UA（微信、QQ、飞书、钉钉、微博……）
  // 会被流式推迟到 <body>。这里元数据只读本地文案，几乎没有等待，所以对所有请求都阻塞出完整的 head。
  // 前提：任何页面的 generateMetadata 都不做 I/O（读库、取远程）；哪天要做，就把这里改成只匹配分享爬虫的 UA。
  htmlLimitedBots: /.*/,
  // 含原生依赖或 wasm 的包不进打包，运行时直接 require
  serverExternalPackages: ["sharp", "@resvg/resvg-js"],
  // 站内没有用 next/image。不关的话 /_next/image 仍对外开着：谁都能让服务器缩图，还会把缩过的分享卡另存一份缓存，
  // 结果删除后从那里仍取得到。设成不优化，这个地址就直接 404
  images: { unoptimized: true },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          // 站内没有用到这些能力，显式关掉（相机不在其列：照片选择用的是系统相机，不走网页权限）
          { key: "Permissions-Policy", value: "geolocation=(), microphone=(), payment=(), usb=()" },
        ],
      },
      // 开发时不缓存：改了图要立刻看到
      ...(isDev ? [] : ["/art/:path*", "/pets/:path*", "/icon.svg"].map((source) => ({ source, headers: [artCache] }))),
      {
        // 抠图的运行时、模型、worker：换版本就换目录名，可以长期缓存
        source: "/pet-cutout/:path*",
        headers: [
          { key: "Content-Security-Policy", value: workerCsp },
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      {
        // 网页楷体的分片文件名带内容哈希，换了字就换名，可以长期缓存。
        source: "/fonts/:file*.woff2",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        // 分片声明（kai.css、song.css）：app/layout.tsx 的 href 带内容哈希（?v=），内容变了地址就变，和 woff2 一个道理。
        // 只认带 ?v= 的请求：读不到哈希时退回的裸地址不缓存，照旧每次核对。
        source: "/fonts/:name(kai|song).css",
        has: [{ type: "query", key: "v", value: "[0-9a-f]{8}" }],
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
