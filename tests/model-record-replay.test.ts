import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ModelError, type ModelRequest, type ModelStreamEvent } from "@/lib/contracts";
import { createRecorder, createReplayModel, createScriptedModel } from "@/lib/platform/model";
import { requestKey } from "@/lib/platform/model/util";

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(path.join(tmpdir(), "mx-replay-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const req = (text: string, over: Partial<ModelRequest> = {}): ModelRequest => ({
  purpose: "reading.overview",
  messages: [{ role: "user", content: text }],
  ...over,
});

const collect = async (it: AsyncIterable<ModelStreamEvent>) => {
  const out: ModelStreamEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
};

describe("脚本化假模型", () => {
  it("按处理函数返回文本，流式时切块，记录收到的请求", async () => {
    const m = createScriptedModel({ handler: () => "一二三四五六七八九十", chunkSize: 4 });
    const events = await collect(m.stream(req("x")));
    expect(events.filter((e) => e.type === "delta")).toHaveLength(3);
    expect(events.at(-2)).toEqual({ type: "finish", finishReason: "stop" });
    expect(m.calls).toHaveLength(1);
  });

  it("处理函数可以返回 ModelError 让调用失败；空文本算 empty_content；JSON 模式校验", async () => {
    const m = createScriptedModel({
      handler: (_r, i) => (i === 0 ? new ModelError("timeout", "慢") : i === 1 ? "  " : "不是 JSON"),
    });
    await expect(m.complete(req("a"))).rejects.toMatchObject({ code: "timeout" });
    await expect(m.complete(req("b"))).rejects.toMatchObject({ code: "empty_content" });
    await expect(m.complete(req("c", { json: { mode: "object" } }))).rejects.toMatchObject({ code: "invalid_json" });
  });
});

describe("录制与回放", () => {
  it("录一次，回放得到同样的文本与分块；录制文件不含请求内容", async () => {
    const dir = tmp();
    const inner = createScriptedModel({ handler: () => "古人云：甲乙丙丁", chunkSize: 3 });
    const rec = createRecorder(inner, dir);
    const secret = req("提示词里有名字雪团与生日 2021-06-15");
    const live = await collect(rec.stream(secret));
    const liveComplete = await rec.complete(req("另一个调用", { purpose: "vision.extract" }));

    const files = readdirSync(dir);
    expect(files).toHaveLength(2);
    expect(files.some((f) => f.startsWith("reading.overview."))).toBe(true);
    for (const f of files) {
      const text = readFileSync(path.join(dir, f), "utf8");
      expect(text).not.toContain("雪团");
      expect(text).not.toContain("2021-06-15");
    }

    const replay = createReplayModel(dir);
    expect(await collect(replay.stream(secret))).toEqual(live);
    expect((await replay.complete(req("另一个调用", { purpose: "vision.extract" }))).text).toBe(liveComplete.text);
    expect(replay.info.mode).toBe("replay");
  });

  it("没有录制时给出清楚的错误，并提示怎么重新录", async () => {
    const replay = createReplayModel(tmp());
    const err = (await replay.complete(req("没录过")).catch((e) => e)) as ModelError;
    expect(err.code).toBe("not_found");
    expect(err.message).toContain("重新录制");
  });

  it("请求键随提示词、参数变化；图片只取哈希", () => {
    const a = requestKey(req("甲"));
    expect(requestKey(req("甲"))).toBe(a);
    expect(requestKey(req("乙"))).not.toBe(a);
    expect(requestKey(req("甲", { temperature: 0.5 }))).not.toBe(a);
    const img = (data: string): ModelRequest => ({
      purpose: "vision.extract",
      messages: [{ role: "user", content: [{ type: "image", dataUrl: `data:image/jpeg;base64,${data}` }] }],
    });
    expect(requestKey(img("AAAA"))).not.toBe(requestKey(img("BBBB")));
    expect(requestKey(img("AAAA"))).toMatch(/^vision\.extract\.[0-9a-f]{16}$/);
  });
});
