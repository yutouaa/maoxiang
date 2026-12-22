import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { maskPhone } from "./phone";

/**
 * 短信发送器的接口。真实短信通道的申请与接入不在这次范围里：先用假实现把整条登录链路跑通，
 * 以后接真实通道只需要再写一个实现这个接口的文件，登录与防刷的代码不用改。
 *
 * 约定：send 失败就抛异常（服务层翻成 sms_failed）；实现里不要把完整号码或验证码写进日志。
 */
export interface SmsMessage {
  /** 规范形态（+86 加 11 位）。 */
  phone: string;
  code: string;
}

export interface SmsSender {
  readonly provider: string;
  send(message: SmsMessage): Promise<void>;
}

export interface FakeSmsOptions {
  /** 把验证码打印到服务端终端（开发时用它登录）。 */
  echo: boolean;
  /** 追加写入的文件（每行一个 JSON：号码、验证码、时间），e2e 取验证码用。 */
  outboxFile?: string | null;
  /** 进程内的收件箱，单元测试直接读它。 */
  outbox?: SmsMessage[];
  write?: (line: string) => void;
}

/**
 * 假短信：不联网、不真发。验证码只会出现在三个地方，都是显式开启的开发用途：
 * 终端（SMS_FAKE_ECHO）、文件（SMS_FAKE_OUTBOX）、测试传入的内存数组。结构化日志里一概不出现。
 * 三处都没开就当发送失败：没人拿得到这条验证码，不能让页面说「已发送」。
 */
export function createFakeSmsSender(opts: FakeSmsOptions): SmsSender {
  const write = opts.write ?? ((line: string) => process.stderr.write(line + "\n"));
  return {
    provider: "fake",
    async send(message) {
      if (!opts.echo && !opts.outboxFile && !opts.outbox) throw new Error("假短信没有开启回显，验证码没有去处；本机调试设 SMS_FAKE_ECHO=1");
      opts.outbox?.push({ ...message });
      if (opts.outboxFile) {
        mkdirSync(path.dirname(path.resolve(opts.outboxFile)), { recursive: true });
        appendFileSync(opts.outboxFile, JSON.stringify({ phone: message.phone, code: message.code, at: new Date().toISOString() }) + "\n");
      }
      if (opts.echo) write(`[假短信·仅开发用] 发给 ${maskPhone(message.phone)} 的验证码：${message.code}`);
    },
  };
}
