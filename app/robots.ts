import type { MetadataRoute } from "next";

/**
 * 页面都可以抓；接口不让抓，但分享预览要用到的两类图放行。
 * - 结果页不在这里禁：它本来就带 `noindex, nofollow`，爬虫必须能抓到页面才读得到这个标记；
 *   在 robots 里禁掉，反而让「没抓过内容、只凭链接」的网址有机会进索引，Twitter、Facebook 的预览爬虫也拿不到它的 og 标签。
 * - 分享卡图（/api/{物种}/card/{编号}.png、.og.png）与首页品牌图（/api/brand/og.png）是 og:image 的目标，
 *   预览爬虫遵守 robots.txt，被拦了就没有缩略图。结果编号是随机串，图只有拿到链接的人才找得到。
 * - 不写 sitemap 与 host：它们要带域名，不在这里定。
 * Next 先输出全部 Allow 再输出 Disallow；按 RFC 9309，爬虫取最长匹配，所以更具体的 Allow 能压过 `/api/`。
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/api/brand/og.png", "/api/*/card/"],
      disallow: ["/api/"],
    },
  };
}
