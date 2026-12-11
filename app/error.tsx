"use client";

import { useEffect } from "react";
import { Button, LinkButton } from "@/components/ui/Button";
import PageShell from "@/components/ui/PageShell";

/** 页面渲染中途出错时的兜底：说一句人话，给重试与回首页，不展示堆栈 */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    // 只留在浏览器控制台；不上报、不外发
    console.error(error);
  }, [error]);

  return (
    <PageShell>
      <section className="pt-10" role="alert">
        <h1 className="font-kai text-3xl text-paper">页面出了点问题</h1>
        <p className="mt-4 leading-8 text-paper-dim">不是你的操作有误，请重试一次；还不行的话，稍后再来。</p>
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
