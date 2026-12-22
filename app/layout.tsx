import type { Metadata, Viewport } from "next";
import { SITE_DISCLAIMER_SHORT, SITE_NAME, SITE_SLOGAN } from "@/components/site";
import "./globals.css";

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
  themeColor: "#f4f0df",
  colorScheme: "light",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="flex flex-col antialiased">
        {/* 网页宋体（标题）与楷体（古籍原文）的分片声明：构建前由 fonts:ensure 生成，不在打包图里，所以用 link；React 会把它提到 head 里 */}
        {/* eslint-disable-next-line @next/next/no-css-tags */}
        <link rel="stylesheet" href="/fonts/song.css" precedence="default" />
        {/* eslint-disable-next-line @next/next/no-css-tags */}
        <link rel="stylesheet" href="/fonts/kai.css" precedence="default" />
        {children}
      </body>
    </html>
  );
}
