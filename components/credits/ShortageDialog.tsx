"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button } from "../ui/Button";
import { TOP_UP_CLOSED } from "./top-up";

/**
 * 都选好了、点了提交，才发现点数不够：在原页面弹一次，关掉就回到原处，填过的都还在。之前不提醒、不拦。
 * message：服务端说的「用多少、还有多少」；children：这一页什么还留着。渲染出来就打开，不用时不渲染，与 LoginDialog 同一套做法。
 */
export default function ShortageDialog({ message, children, onClose }: { message: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const textId = useId();

  useEffect(() => {
    // 不在清理里 close()，理由见 LoginDialog
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={textId}
      onClose={onClose}
      className="frame m-auto max-h-[90dvh] w-[min(88vw,24rem)] overflow-y-auto px-6 py-7 text-paper backdrop:bg-deep/80 sm:px-8 sm:py-8"
    >
      <h2 id={titleId} className="text-2xl tracking-[0.08em] text-paper">
        点数不够了
      </h2>
      <div id={textId}>
        <p className="mt-3 leading-8">{message}</p>
        <p className="leading-8">{children}</p>
        <p className="mt-2 text-sm leading-7 text-paper-dim">{TOP_UP_CLOSED}</p>
      </div>
      <Button variant="secondary" className="mt-5 w-full" onClick={() => ref.current?.close()}>
        知道了
      </Button>
    </dialog>
  );
}
