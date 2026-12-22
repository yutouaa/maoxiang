"use client";

import { useEffect, useId, useRef } from "react";
import type { AccountUser } from "@/lib/auth/api-paths";
import { Button } from "../ui/Button";
import LoginForm from "./LoginForm";

/**
 * 在原页面弹出的登录框：起盘、识别照片、生成解读碰到「请先登录」时用。不跳页，页面上填过的内容与选好的照片都留着。
 * 渲染出来就打开，不用时不渲染。用原生 dialog 的 showModal：焦点圈在框里、背后不可操作、Esc 关闭。
 */
export default function LoginDialog({ onSignedIn, onClose }: { onSignedIn: (user: AccountUser) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    // 不在清理里 close()：开发模式 StrictMode 会先清理再重挂，close 事件晚一步到达，会把刚开的框关掉
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  function signedIn(user: AccountUser) {
    const dialog = ref.current;
    // 验证码还在校验时人按了 Esc：框已经没了，就当取消，不替人提交
    if (!dialog?.open) return;
    dialog.close(); // 先关：焦点回到弹框前的按钮上
    onSignedIn(user);
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto max-h-[90dvh] w-[min(92vw,26rem)] overflow-y-auto rounded-sm border border-(--color-line) bg-ink-2 p-5 text-paper backdrop:bg-black/75"
    >
      <h2 id={titleId} className="font-kai text-xl tracking-[0.15em] text-gold">
        先登录，再继续
      </h2>
      <p className="mt-3 mb-5 text-sm leading-7 text-paper-dim">用手机号登录后接着往下走，这一页填过的内容和选好的照片都还在。</p>
      <LoginForm onSignedIn={signedIn} />
      <Button variant="ghost" className="mt-4" onClick={() => ref.current?.close()}>
        先不登录
      </Button>
    </dialog>
  );
}
