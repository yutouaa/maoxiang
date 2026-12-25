import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Metadata, Viewport } from "next";
import { SITE_DISCLAIMER_SHORT, SITE_NAME, SITE_SLOGAN } from "@/components/site";
import PageTurn from "@/components/ui/PageTurn";
import "./globals.css";

/**
 * 网页字体的分片声明（public/fonts/<名>.css，构建前由 fonts:ensure 生成）。文件名固定，内容变了地址就得变：
 * href 带内容哈希（?v=前 8 位），next.config.ts 给带 ?v= 的请求长期缓存，回访时不用再为它们等一个往返。
 * 新增 css 文件（scripts/fonts/config.mjs 的 WEB_FACES 里 css 路径变了）要加到这里，tests/card/fonts.test.ts 会核对。
 */
const FONT_CSS = ["song", "kai"] as const;

/** 读不到文件就退回不带哈希的地址（照旧每次核对）。生产环境算一次留着；开发时每次都读，字体重建后不必重启 */
const hrefCache = new Map<string, string>();
function fontCssHref(name: string): string {
  const cached = hrefCache.get(name);
  if (cached) return cached;
  let href = `/fonts/${name}.css`;
  try {
    const hash = createHash("sha256").update(readFileSync(path.join(process.cwd(), "public", "fonts", `${name}.css`))).digest("hex").slice(0, 8);
    href = `${href}?v=${hash}`;
    if (process.env.NODE_ENV === "production") hrefCache.set(name, href);
  } catch {}
  return href;
}

const DESCRIPTION = `${SITE_SLOGAN}。为你的宠物排三柱、观面相，每一句都标明依据。${SITE_DISCLAIMER_SHORT}。`;

export const metadata: Metadata = {
  title: { default: `${SITE_NAME} · ${SITE_SLOGAN}`, template: `%s · ${SITE_NAME}` },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  openGraph: {
    type: "website",
    locale: "zh_CN",
    siteName: SITE_NAME,
    title: `${SITE_NAME} · ${SITE_SLOGAN}`,
    description: DESCRIPTION,
  },
};

// 不设 maximum-scale 与 user-scalable，允许用户缩放（可访问性验收 6）
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f7eee9",
  colorScheme: "light",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // 内联写明 root 这个名字：React 只给它管着的元素做过渡，换页时会把整页（root）的那张快照撤掉，写明了它就不动（见 PageTurn）
    <html lang="zh-CN" style={{ viewTransitionName: "root" }}>
      <body className="flex flex-col antialiased">
        {/* 网页小楷（标题）与楷体（正文、古籍原文）的分片声明：构建前由 fonts:ensure 生成，不在打包图里，所以用 link；React 会把它提到 head 里 */}
        {FONT_CSS.map((name) => (
          <link key={name} rel="stylesheet" href={fontCssHref(name)} precedence="default" />
        ))}
        {children}
        <PageTurn />
      </body>
    </html>
  );
}
