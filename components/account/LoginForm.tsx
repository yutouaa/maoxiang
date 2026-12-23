"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { CODE_LENGTH, type AccountUser } from "@/lib/auth/api-paths";
import { maskPhone, normalizePhone } from "@/lib/auth/phone";
import { ApiError } from "../api/errors";
import { refreshCredits } from "../credits/refresh";
import { Button } from "../ui/Button";
import Notice from "../ui/Notice";
import { sendCode, verifyCode } from "./client";
import { digitsOnly } from "./format";
import { useCooldown } from "./useCooldown";

/** 冷却类的限流（Retry-After 不超过这个秒数）说明刚发过码：直接带用户去填码，不让他对着一个不动的按钮发愣 */
const COOLDOWN_RETRY_MAX_SEC = 60;

type Step = "phone" | "code";

/**
 * 手机号验证码登录：两步，先填号码拿验证码，再填验证码。没有账号会顺带创建（服务端做），页面不区分登录与注册。
 * 号码在页面里只以打码形态回显；提示文字与错误都来自服务端的中文 message，限流给的等待秒数驱动「重新获取」的倒计时。
 * 焦点：进入第二步落在验证码输入框；回到第一步落在号码输入框。
 */
export default function LoginForm({ onSignedIn }: { onSignedIn: (user: AccountUser) => void }) {
  const [step, setStep] = useState<Step>("phone");
  const [phoneText, setPhoneText] = useState("");
  const [phone, setPhone] = useState<string | null>(null); // 规范形态 +86…，只在内存里
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentNote, setSentNote] = useState<string | null>(null);
  const [left, startCooldown] = useCooldown();
  const phoneRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const phoneId = useId();
  const codeId = useId();
  const wasCodeStep = useRef(false);

  useEffect(() => {
    if (step === "code") codeRef.current?.focus();
    else if (wasCodeStep.current) phoneRef.current?.focus();
    wasCodeStep.current = step === "code";
  }, [step]);

  async function requestCode(target: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await sendCode(target);
      setPhone(target);
      setCode("");
      setSentNote(`验证码已发送到 ${maskPhone(target)}，${Math.round(res.expiresInSec / 60)} 分钟内有效。`);
      startCooldown(res.resendAfterSec);
      setStep("code");
    } catch (err) {
      const e = err instanceof ApiError ? err : null;
      if (e?.code === "rate_limited" && e.retryAfterSec && e.retryAfterSec <= COOLDOWN_RETRY_MAX_SEC) {
        // 刚发过：验证码还在路上或在手机里
        setPhone(target);
        setSentNote(null);
        startCooldown(e.retryAfterSec);
        setStep("code");
      }
      setError(e?.message ?? "请稍后再试。");
    } finally {
      setBusy(false);
    }
  }

  function onPhoneSubmit(ev: FormEvent) {
    ev.preventDefault();
    const target = normalizePhone(phoneText);
    if (!target) {
      setError("请输入 11 位中国大陆手机号。");
      phoneRef.current?.focus();
      return;
    }
    void requestCode(target);
  }

  async function onCodeSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (!phone) return;
    if (code.length !== CODE_LENGTH) {
      setError(`请输入 ${CODE_LENGTH} 位验证码。`);
      codeRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await verifyCode(phone, code);
      void refreshCredits(); // 登录了：页头右上角的余额出来
      onSignedIn(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "请稍后再试。");
      // 验证码错了或失效：清掉重填；次数用完、过期要重新获取，输入框清空也不留旧码
      setCode("");
      codeRef.current?.focus();
      setBusy(false);
    }
  }

  function resend() {
    // 倒计时中按钮是 aria-disabled（保留焦点），点击在这里拦下
    if (busy || left > 0 || !phone) return;
    void requestCode(phone);
  }

  function changePhone() {
    setStep("phone");
    setError(null);
    setSentNote(null);
    setCode("");
  }

  return (
    <div className="space-y-5">
      {step === "phone" ? (
        <form onSubmit={onPhoneSubmit} noValidate className="space-y-5" aria-label="手机号登录">
          <div className="slip-row [--slip-label-wide:5rem] [--slip-label:4.5rem]">
            <label className="field-label" htmlFor={phoneId}>
              手机号
            </label>
            <input
              ref={phoneRef}
              id={phoneId}
              name="phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              className="field-input"
              value={phoneText}
              onChange={(e) => setPhoneText(e.target.value)}
              placeholder="11 位手机号"
              maxLength={20}
              spellCheck={false}
              enterKeyHint="send"
              required
              aria-invalid={error ? true : undefined}
              aria-describedby={`${phoneId}-hint`}
            />
            <p id={`${phoneId}-hint`} className="slip-note">
              只支持中国大陆手机号。没有账号会自动创建；号码用来登录和收验证码，页面上只显示打码后的样子。
            </p>
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <Button type="submit" loading={busy} sheen>
            {busy ? "发送中…" : "获取验证码"}
          </Button>
        </form>
      ) : (
        <form onSubmit={(ev) => void onCodeSubmit(ev)} noValidate className="space-y-5" aria-label="输入验证码">
          {sentNote && <Notice>{sentNote}</Notice>}
          <div className="slip-row [--slip-label-wide:5rem] [--slip-label:4.5rem]">
            <label className="field-label" htmlFor={codeId}>
              验证码{phone ? `（${maskPhone(phone)}）` : ""}
            </label>
            <input
              ref={codeRef}
              id={codeId}
              name="code"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="one-time-code"
              className="field-input tracking-[0.5em]"
              value={code}
              onChange={(e) => setCode(digitsOnly(e.target.value, CODE_LENGTH))}
              placeholder={"·".repeat(CODE_LENGTH)}
              maxLength={CODE_LENGTH * 2} // 允许粘贴带空格的「123 456」，onChange 里再收成纯数字
              spellCheck={false}
              enterKeyHint="go"
              required
              aria-invalid={error ? true : undefined}
            />
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" loading={busy} sheen>
              {busy ? "登录中…" : "登录"}
            </Button>
            <Button variant="secondary" onClick={resend} aria-disabled={busy || left > 0 || undefined} data-action="resend">
              {left > 0 ? `重新获取（${left} 秒）` : "重新获取验证码"}
            </Button>
            <Button variant="ghost" onClick={changePhone} disabled={busy}>
              换号码
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
