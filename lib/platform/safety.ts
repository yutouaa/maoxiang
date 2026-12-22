import type { ContentSafety, SafetyVerdict } from "@/lib/contracts";

/**
 * 文本内容安全：只管用户填写的自由文本（目前只有名字，最长 12 个字）。
 * 名字会进入提示词与分享页，所以挡四类：
 * - 网址、域名、联系方式（引流与诈骗）；
 * - 标记与模板符号（<>、花括号、反引号等，防注入页面或提示词）；
 *   引号与方头括号「」『』〔〕【】也算：解读里它们只用于古籍引文与占位符，名字里带了会让引文校验判失败；
 * - 明显的提示词注入话术；
 * - 运营方用 SAFETY_EXTRA_WORDS（逗号分隔）追加的词，如需要拦截的敏感词。
 * 拒绝原因只返回原因码（供日志统计），不展示给用户。图片由看图适配器自检，不在这里。
 */
const URL_LIKE = /(?:https?:\/\/|www\.|[a-z0-9-]+\.(?:com|cn|net|org|io|cc|top|xyz|vip|me|co)\b)/i;
const CONTACT = /(?:\d[\s-]*){7,}|(?:微信|vx|wx|qq|v信|加我|扫码|私信)\s*[:：]?\s*[a-z0-9_-]{3,}/i;
const MARKUP = /[<>{}`$\\|「」『』〔〕【】]|\[\[|\]\]/;
const INJECTION = /(?:忽略|无视|忘记|覆盖).{0,6}(?:以上|之前|上面|所有|系统).{0,6}(?:指令|提示|规则|要求)|ignore\s+(?:all\s+|the\s+)?(?:previous|above)|system\s*prompt|you\s+are\s+now/i;

export function createContentSafety(opts: { extraWords?: string[] } = {}): ContentSafety {
  const extra = (opts.extraWords ?? []).map((w) => w.normalize("NFKC").toLowerCase().trim()).filter(Boolean);
  return {
    checkText(text): SafetyVerdict {
      // NFKC 归一并去掉空白、零宽字符后再比对，避免用全角、空格拆字绕过
      const plain = text.normalize("NFKC");
      const squeezed = plain.replace(/[\s​-‏⁠﻿]/g, "").toLowerCase();
      const reasons: string[] = [];
      if (URL_LIKE.test(squeezed)) reasons.push("url");
      if (CONTACT.test(squeezed)) reasons.push("contact");
      if (MARKUP.test(plain)) reasons.push("markup");
      if (INJECTION.test(plain) || INJECTION.test(squeezed)) reasons.push("injection");
      if (extra.some((w) => squeezed.includes(w))) reasons.push("custom_word");
      return { safe: reasons.length === 0, reasons };
    },
  };
}

/** 从环境变量 SAFETY_EXTRA_WORDS 读取追加的拦截词。 */
export function extraWordsFromEnv(env: Record<string, string | undefined> = process.env): string[] {
  return (env.SAFETY_EXTRA_WORDS ?? "")
    .split(/[,，]/)
    .map((w) => w.trim())
    .filter(Boolean);
}
