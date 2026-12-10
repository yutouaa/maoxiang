import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "毛相",
  description: "以古籍为据，为你的宠物排三柱、观面相。仅供娱乐。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
