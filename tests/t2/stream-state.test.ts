import { describe, expect, it } from "vitest";
import { NdjsonEventParser } from "@/lib/contracts";
import { allCatFixtures } from "@/fixtures";
import { readFixtureEvents, readFixtureEventsText } from "@/fixtures/node";
import { INITIAL_STREAM, reduceStream, type StreamState } from "@/components/result/state";

function replay(events: ReturnType<typeof readFixtureEvents>): StreamState {
  return events.reduce(reduceStream, reduceStream(INITIAL_STREAM, { type: "start" }));
}

describe("解读流状态机（用 fixtures 的事件流回放）", () => {
  for (const s of allCatFixtures) {
    it(`${s.dir}：正常流以 reading 与 done 收尾，最终以 reading 为准`, () => {
      const events = readFixtureEvents(s);
      // 中途状态：lore 之后、reading 之前，已有流式文本，还没有最终版
      const readingAt = events.findIndex((e) => e.type === "reading");
      const mid = events.slice(0, readingAt).reduce(reduceStream, reduceStream(INITIAL_STREAM, { type: "start" }));
      expect(mid.phase).toBe("streaming");
      expect(mid.reading).toBeNull();
      expect(Object.values(mid.deltas).join("").length).toBeGreaterThan(0);

      const end = replay(events);
      expect(end.phase).toBe("done");
      expect(end.reading).toEqual(s.reading);
      expect(end.degraded).toBeNull();
      expect(end.deltas).toEqual({});
      expect(end.shareUrl).toMatch(/^\//);
      expect(end.lore?.hits.length).toBe(s.lore.hits.length);
    });

    it(`${s.dir}：流式文本拼起来就是最终各节正文（delta 与 reading 一致）`, () => {
      const events = readFixtureEvents(s);
      const readingAt = events.findIndex((e) => e.type === "reading");
      const mid = events.slice(0, readingAt).reduce(reduceStream, reduceStream(INITIAL_STREAM, { type: "start" }));
      for (const section of s.reading.sections) {
        const streamed = mid.deltas[section.key];
        if (streamed !== undefined) expect(streamed).toBe(section.blocks.map((b) => b.text).join(""));
      }
    });

    it(`${s.dir}：降级流丢弃已收到的 delta，以规则版 reading 为准，并记下原因`, () => {
      const end = replay(readFixtureEvents(s, "degraded"));
      expect(end.phase).toBe("done");
      expect(end.reading?.generatedBy).toBe("rules");
      expect(end.degraded).toBe(end.reading?.degradedReason);
      expect(end.deltas).toEqual({});
    });
  }

  it("degraded 事件一到，之前的 delta 立刻作废", () => {
    const events = readFixtureEvents(allCatFixtures[0], "degraded");
    const i = events.findIndex((e) => e.type === "degraded");
    const before = events.slice(0, i).reduce(reduceStream, reduceStream(INITIAL_STREAM, { type: "start" }));
    expect(Object.keys(before.deltas).length).toBeGreaterThan(0);
    const after = reduceStream(before, events[i]);
    expect(after.deltas).toEqual({});
    expect(after.degraded).not.toBeNull();
    expect(after.phase).toBe("streaming");
  });

  it("reset 清空已收到的 delta", () => {
    let st = reduceStream(INITIAL_STREAM, { type: "start" });
    st = reduceStream(st, { type: "delta", data: { sectionKey: "overview", text: "甲" } });
    st = reduceStream(st, { type: "delta", data: { sectionKey: "overview", text: "乙" } });
    expect(st.deltas.overview).toBe("甲乙");
    st = reduceStream(st, { type: "reset", data: { reason: "critic_retry" } });
    expect(st.deltas).toEqual({});
    expect(st.activeKey).toBeNull();
  });

  it("error 事件结束流并保留可展示的错误", () => {
    let st = reduceStream(INITIAL_STREAM, { type: "start" });
    st = reduceStream(st, { type: "error", data: { code: "conflict", message: "解读正在生成，请稍候。" } });
    expect(st.phase).toBe("error");
    expect(st.error).toEqual({ code: "conflict", message: "解读正在生成，请稍候。" });
  });

  it("从记录恢复：已完成的解读直接是最终版（含降级原因）", () => {
    const rules = allCatFixtures[0].readingDegraded;
    const st = reduceStream(INITIAL_STREAM, { type: "restore", reading: rules });
    expect(st.phase).toBe("done");
    expect(st.reading).toBe(rules);
    expect(st.degraded).toBe(rules.degradedReason);
  });

  it("事件在任意位置被切开（汉字的字节边界）也能解析，状态与整块解析一致", () => {
    const sample = allCatFixtures[0];
    const text = readFixtureEventsText(sample);
    const bytes = new TextEncoder().encode(text);
    const decoder = new TextDecoder();
    const parser = new NdjsonEventParser();
    const events = [];
    for (let i = 0; i < bytes.length; i += 7) events.push(...parser.push(decoder.decode(bytes.subarray(i, i + 7), { stream: true })));
    events.push(...parser.push(decoder.decode()), ...parser.flush());
    expect(replay(events)).toEqual(replay(readFixtureEvents(sample)));
  });
});
