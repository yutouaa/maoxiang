"use client";

import { useEffect, useRef } from "react";
import { Button, LinkButton } from "@/components/ui/Button";
import PageHead from "@/components/ui/PageHead";
import PageShell from "@/components/ui/PageShell";

/**
 * 页面渲染中途出错时的兜底：说一句人话，给重试与回首页，不展示堆栈。
 * 焦点：出错时原来聚焦的元素已经被换掉，焦点会掉回页面顶部。这里把焦点放到标题上（标题用 aria-describedby 带上说明），
 * 读屏用户直接听到发生了什么，键盘用户再按一下 Tab 就是「重试」。不再叠一层 role="alert"，免得同一段话读两遍。
 */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // 只留在浏览器控制台；不上报、不外发
    console.error(error);
  }, [error]);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  return (
    <PageShell>
      <PageHead title="页面出了点问题" titleProps={{ ref: titleRef, tabIndex: -1, "aria-describedby": "error-hint", className: "outline-none" }} />
      <section className="pt-10">
        <p id="error-hint" className="text-lg leading-9 text-paper">
          不是你的操作有误，请重试一次；还不行的话，稍后再来。
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button onClick={() => retry()}>重试</Button>
          <LinkButton href="/" variant="secondary">
            回到首页
          </LinkButton>
        </div>
      </section>
    </PageShell>
  );
}
