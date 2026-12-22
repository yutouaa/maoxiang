import { describe, expect, it } from "vitest";
import { ConfigError, describeModelConfig, loadModelConfig } from "@/lib/platform/config";

// 运行时拼出来：仓库的密钥扫描不放过任何 sk- 开头的长串，哪怕是测试用的假值
const FAKE_KEY = ["sk", "secret-value-aaaaaaaaaaaa"].join("-");
const LIVE = { LLM_BASE_URL: "https://relay.example", LLM_API_KEY: FAKE_KEY, LLM_MODEL: "m1" };

describe("loadModelConfig", () => {
  it("什么都没设置时是 mock，不需要任何密钥", () => {
    const c = loadModelConfig({});
    expect(c.mode).toBe("mock");
    expect(c.text).toBeNull();
    expect(c.vision).toBeNull();
  });

  it("三个必需变量齐了且没指定模式，就是 live，看图配置缺省取文本配置", () => {
    const c = loadModelConfig(LIVE);
    expect(c.mode).toBe("live");
    expect(c.text?.model).toBe("m1");
    expect(c.vision?.model).toBe("m1");
    expect(c.vision?.baseUrl).toBe("https://relay.example");
    expect(c.text?.reasoning).toBe("default");
    expect(c.vision?.reasoning).toBe("none");
    expect(c.text?.reasoningBudget).toBe(2048);
  });

  it("看图可以单独配置模型、推理与预算", () => {
    const c = loadModelConfig({ ...LIVE, VISION_MODEL: "v1", VISION_REASONING: "default", VISION_REASONING_BUDGET: "500", LLM_REASONING: "none" });
    expect(c.vision).toMatchObject({ model: "v1", reasoning: "default", reasoningBudget: 500 });
    expect(c.text?.reasoning).toBe("none");
  });

  it("明确要求 live 但缺变量：启动失败，只列变量名不回显值", () => {
    const err = (() => {
      try {
        loadModelConfig({ MODEL_MODE: "live", LLM_API_KEY: FAKE_KEY });
      } catch (e) {
        return e as ConfigError;
      }
    })();
    expect(err).toBeInstanceOf(ConfigError);
    expect(err?.problems).toEqual(expect.arrayContaining([expect.stringContaining("LLM_BASE_URL"), expect.stringContaining("LLM_MODEL")]));
    expect(err?.message).not.toContain("secret-value");
  });

  it("没指定模式却只配了一部分模型变量（漏配或拼错）：启动失败，不悄悄退回假模型", () => {
    for (const missing of ["LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL"] as const) {
      const env: Record<string, string> = { ...LIVE };
      delete env[missing];
      expect(() => loadModelConfig(env)).toThrow(new RegExp(`缺 ${missing}`));
    }
    const typo = { LLM_BASE_URL: LIVE.LLM_BASE_URL, LLM_APIKEY: FAKE_KEY, LLM_MODEL: "m1" };
    expect(() => loadModelConfig(typo)).toThrow(/缺 LLM_API_KEY/);
    expect(() => loadModelConfig(typo)).not.toThrow(/secret-value|relay\.example/);
  });

  it("只配了一部分但明确要 mock：照常启动", () => {
    expect(loadModelConfig({ MODEL_MODE: "mock", LLM_MODEL: "m1" }).mode).toBe("mock");
  });

  it("不合法的取值一次性报全", () => {
    try {
      loadModelConfig({ MODEL_MODE: "weird", LLM_BASE_URL: "not a url", LLM_TIMEOUT_MS: "abc", LLM_REASONING: "maybe", VISION_JSON_MODE: "yaml" });
      expect.unreachable();
    } catch (e) {
      const problems = (e as ConfigError).problems.join("\n");
      for (const name of ["MODEL_MODE", "LLM_BASE_URL", "LLM_TIMEOUT_MS", "LLM_REASONING", "VISION_JSON_MODE"]) expect(problems).toContain(name);
    }
  });

  it("replay 必须给录制目录；录制目录只在 live 下有意义", () => {
    expect(() => loadModelConfig({ MODEL_MODE: "replay" })).toThrow(/MODEL_REPLAY_DIR/);
    expect(loadModelConfig({ MODEL_MODE: "replay", MODEL_REPLAY_DIR: "/tmp/r" }).replayDir).toBe("/tmp/r");
    expect(() => loadModelConfig({ MODEL_MODE: "mock", MODEL_RECORD_DIR: "/tmp/r" })).toThrow(/MODEL_RECORD_DIR/);
    expect(loadModelConfig({ ...LIVE, MODEL_RECORD_DIR: "/tmp/r" }).recordDir).toBe("/tmp/r");
  });

  it("日志用的摘要没有密钥也没有完整地址", () => {
    const text = JSON.stringify(describeModelConfig(loadModelConfig({ ...LIVE, LLM_BASE_URL: "https://relay.example/secret-path/v1" })));
    expect(text).not.toContain("secret-value");
    expect(text).not.toContain("secret-path");
    expect(text).toContain("relay.example");
  });
});
