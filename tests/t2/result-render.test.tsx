import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { allCatFixtures, catFixtures, featuresEmptyFixture, featuresRejectedFixture } from "@/fixtures";
import { loadCopy } from "@/components/copy/load";
import ChartPanel from "@/components/result/ChartPanel";
import { FeatureAddPicker } from "@/components/result/FeatureAdd";
import FeatureEditor from "@/components/result/FeatureEditor";
import FeaturePanel from "@/components/result/FeaturePanel";
import FlowCards from "@/components/result/FlowCards";
import ReadingView from "@/components/result/ReadingView";
import { INITIAL_STREAM, reduceStream, type StreamState } from "@/components/result/state";
import { parseVocab } from "@/components/result/vocab-parse";

const copy = loadCopy("cat")!;
const html = (node: React.ReactElement) => renderToStaticMarkup(node);
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

const vocab = parseVocab({
  residual: "其他",
  features: [
    { id: "毛色", photo_observable: "是", cardinality: "one", atoms: [{ id: "纯白", gloss: "通身白色" }, { id: "纯黑", gloss: "通身黑色" }] },
    { id: "尾色", photo_observable: "是", cardinality: "one", atoms: [{ id: "黑" }, { id: "白" }] },
    { id: "眼色", photo_observable: "是", cardinality: "one", atoms: [{ id: "金" }, { id: "银" }] },
    { id: "耳", photo_observable: "部分", cardinality: "one", atoms: [{ id: "大" }, { id: "小" }] },
    { id: "声", photo_observable: "否", cardinality: "one", atoms: [{ id: "细" }] },
  ],
});

describe("盘面（三种生日模式各一）", () => {
  for (const s of allCatFixtures) {
    it(`${s.dir}：三柱、五行、十神、纳音都有，时柱固定为「无」，输出里没有时柱衍生字段`, () => {
      const out = html(<ChartPanel chart={s.chart} copy={copy.result.chart} />);
      const plain = text(out);
      for (const k of ["year", "month", "day"] as const) {
        expect(plain).toContain(s.chart.pillars[k].nayin);
        // 竖排的干支给读屏念完整的一个词（sr-only），视觉上的竖排版本对读屏隐藏
        expect(out).toContain(`<span class="sr-only">${s.chart.pillars[k].ganzhi}</span>`);
      }
      expect(plain).toContain("时柱");
      expect(plain).toContain("出生时刻无从查考，不排时柱");
      expect(plain).toContain("日主"); // 日柱十神列显示「日主」
      expect(plain).toContain("五行分布");
      // 五个元素的计数都在
      for (const e of ["木", "火", "土", "金", "水"] as const) expect(out).toContain(`${e}${s.chart.elements[e]}`);
      expect(out).not.toMatch(/hour_|时干|时支/);
      expect(out).toMatchSnapshot();
    });
  }

  for (const s of allCatFixtures) {
    it(`${s.dir}：表格每一行的单元格数一样多（干支行不能多出一格把整行挤歪）`, () => {
      const out = html(<ChartPanel chart={s.chart} copy={copy.result.chart} />);
      const rows = [...out.matchAll(/<tr(?: [^>]*)?>([\s\S]*?)<\/tr>/g)].map((m) => (m[1].match(/<t[hd][ >]/g) ?? []).length);
      expect(rows.length).toBeGreaterThanOrEqual(5);
      expect(new Set(rows).size).toBe(1);
      // 干支一行：行标签格在最前，年、月、日三柱按序跟着，最后是时柱「无」
      const ganzhiRow = out.match(/<tr><th[^>]*><span class="sr-only">干支<\/span><\/th>[\s\S]*?<\/tr>/)?.[0] ?? "";
      const spoken = [...ganzhiRow.matchAll(/<span class="sr-only">([^<]+)<\/span>/g)].map((m) => m[1]);
      expect(spoken).toEqual(["干支", ...(["year", "month", "day"] as const).map((k) => s.chart.pillars[k].ganzhi)]);
      expect((ganzhiRow.match(/<t[hd][ >]/g) ?? []).length).toBe(5);
    });
  }

  it("精确日期：没有「到家日盘」「代用」徽标", () => {
    const plain = text(html(<ChartPanel chart={catFixtures.exact.chart} copy={copy.result.chart} />));
    expect(plain).not.toContain("到家日盘");
    expect(plain).not.toContain("代用");
    expect(plain).toContain("按出生日期起盘");
  });

  it("十神、纳音的说明收在一个原生 details 里（触屏、键盘、读屏都能展开），收起时只占一行，说明文字中立", () => {
    const out = html(<ChartPanel chart={catFixtures.exact.chart} copy={copy.result.chart} />);
    const g = copy.result.chart.glossary;
    const details = out.match(/<details[^>]*>([\s\S]*?)<\/details>/)?.[1] ?? "";
    expect(out).not.toMatch(/<details[^>]*\sopen/);
    expect(details).toMatch(/^<summary[^>]*min-h-11[^>]*>十神、纳音是什么？<\/summary>/);
    const plain = text(details);
    expect(plain).toContain(`十神：${g.tenGod}`);
    expect(plain).toContain(`纳音：${g.nayin}`);
    // 不靠悬停：没有 title 属性
    expect(out).not.toContain("title=");
    // 说明只讲是什么，不夸大
    expect(plain).not.toMatch(/决定|注定|命运|吉凶/);
  });

  it("只知年月：日柱标「代用」，并解释日柱借用到家日与月初交节", () => {
    const plain = text(html(<ChartPanel chart={catFixtures.yearMonth.chart} copy={copy.result.chart} />));
    expect(plain).toContain("代用");
    // 解释由各柱的 note 与引擎的 warnings 给出（面板自己不再另写一段）
    expect(plain).toContain("日柱用到家日代用");
    expect(plain).toContain("出生在此之前的话，月柱会不同");
    expect(plain).not.toContain("到家日盘");
  });

  it("到家日：整盘标「到家日盘」徽标（只标一次），逢交节日给出节名与时刻", () => {
    const out = html(<ChartPanel chart={catFixtures.adoption.chart} copy={copy.result.chart} />);
    const plain = text(out);
    // 徽标只出现一次（正文说明里另会提到这个名字）
    expect(out.match(/>到家日盘<\/span>/g)).toHaveLength(1);
    // 「按到家日起盘」只说一遍：盘面角标加引擎的 warnings 已经够了，不再另写一段 chart.mode 的重复
    expect(plain).toContain("三柱均按到家日起盘");
    expect(plain).not.toContain("与真正的生日盘不同");
    expect(plain.match(/按到家日起盘/g)).toHaveLength(1);
    // 交节日：节名与时刻由各柱的 note 和引擎的 warnings 给出，面板自己不再另写一行「本日交…」（三处各说一遍就重复了）
    const { jieDay, term } = catFixtures.adoption.chart.boundary;
    expect(jieDay).toBe(true);
    expect(plain).toContain(`当天${term}交节`); // 各柱的 note：带交节前后各是什么柱
    expect(plain).toContain(`是交节日（${term} `); // 引擎的 warnings
    expect(plain).not.toContain("本日交");
    expect(plain).not.toContain("交节时刻");
  });

  it("只知年月：面板不另写「按出生当月 15 日计」那一段，起算依据只由各柱 note 与引擎 warnings 说", () => {
    const chart = catFixtures.yearMonth.chart;
    const plain = text(html(<ChartPanel chart={chart} copy={copy.result.chart} />));
    expect(plain).not.toContain("按出生当月 15 日计");
    expect(plain).not.toContain("按出生日期起盘");
    expect(plain).toContain("只知出生年月");
    for (const w of chart.warnings) expect(plain).toContain(w);
  });

  it("按出生日期起盘：保留面板自己的那一句", () => {
    expect(text(html(<ChartPanel chart={catFixtures.exact.chart} copy={copy.result.chart} />))).toContain("按出生日期起盘。");
  });
});

describe("补选", () => {
  it("选择器里的确认按钮叫 addConfirm（补选这一项），与入口的「补选一项」不是同一个名字", () => {
    const f = copy.result.features;
    const out = html(<FeatureAddPicker options={[{ id: "毛色" }]} copy={f} onPick={() => {}} onCancel={() => {}} />);
    expect(f.addConfirm).toBe("补选这一项");
    expect(f.addConfirm).not.toBe(f.add);
    expect(out).toMatch(new RegExp(`<button[^>]*type="submit"[^>]*>${f.addConfirm}</button>`));
    expect(out).not.toContain(`>${f.add}<`);
  });
});

describe("补选的表单标题", () => {
  const f = copy.result.features;
  const def = vocab!.features.find((x) => x.id === "毛色")!;
  const editor = (current: string[]) =>
    text(html(<FeatureEditor id="e" feature={def} residual={vocab!.residual} current={current} copy={f} busy={false} error={null} onSave={() => {}} onCancel={() => {}} />));

  it("这一项原先没有值（从补选进来）叫「补选」，已有值的叫「修改」", () => {
    expect(editor([])).toContain("补选「毛色」");
    expect(editor([])).not.toContain("修改「毛色」");
    expect(editor(["纯白"])).toContain("修改「毛色」");
    expect(editor(["纯白"])).not.toContain("补选「毛色」");
  });
});

describe("流年流月", () => {
  it("两张卡：干支、对日主的十神、起止日、与原局的冲合刑害", () => {
    const { chart } = catFixtures.exact;
    const out = text(html(<FlowCards chart={chart} copy={copy.result.flow} />));
    for (const item of [chart.flow.year, chart.flow.month]) {
      expect(out).toContain(item.ganzhi);
      expect(out).toContain(item.tenGod);
      for (const r of item.relations) {
        expect(out).toContain(`与${{ year: "年柱", month: "月柱", day: "日柱" }[r.with]}相${r.type}`);
      }
    }
    expect(out).toContain("据五行生克推演");
  });
});

describe("解读", () => {
  const rc = copy.result.reading;
  const done = (reading = catFixtures.exact.reading): StreamState => reduceStream(INITIAL_STREAM, { type: "restore", reading });

  it("完成态：每个文本块都有依据标签，标签与块的基础一致", () => {
    const { reading } = catFixtures.exact;
    const out = html(<ReadingView state={done()} copy={rc} />);
    const blocks = reading.sections.flatMap((s) => s.blocks);
    expect(out.match(/data-basis="/g)).toHaveLength(blocks.length);
    const classic = blocks.filter((b) => b.basis === "classic").length;
    const derived = blocks.length - classic;
    expect(out.match(/>：这一段引用了古籍条文/g)).toHaveLength(classic);
    expect(out.match(/>：这一段据盘面五行生克推演/g)).toHaveLength(derived);
    expect(out).toContain("AI 措辞，条文由代码引入");
    expect(out).toMatchSnapshot();
  });

  it("引文展开：显示书名、来源层级、逐字原文；原文与数据的 quote 逐字相同", () => {
    for (const s of allCatFixtures) {
      const out = html(<ReadingView state={done(s.reading)} copy={rc} />);
      for (const c of s.reading.citations) {
        expect(text(out)).toContain(c.book);
        expect(text(out)).toContain(c.layer);
        // 展开区里的 blockquote 文本等于 quote 本身
        const quotes = [...out.matchAll(/<blockquote[^>]*>(.*?)<\/blockquote>/g)].map((m) => text(m[1]));
        expect(quotes).toContain(c.quote);
      }
      // 块文本里的「」引文片段也都等于对应条文的 quote
      for (const sec of s.reading.sections) {
        for (const b of sec.blocks) {
          for (const m of b.text.matchAll(/「([^」]*)」/g)) {
            expect(s.reading.citations.map((c) => c.quote)).toContain(m[1]);
          }
        }
      }
    }
  });

  it("引文是原生 details：不依赖脚本也能展开，键盘可达", () => {
    const out = html(<ReadingView state={done()} copy={rc} />);
    expect(out).toContain("<details");
    expect(out).toContain("<summary");
    expect(out).toContain("查看出处");
  });

  it("降级态：能看出「由规则条文生成」，并说明原因", () => {
    const rules = catFixtures.exact.readingDegraded;
    const out = html(<ReadingView state={done(rules)} copy={rc} />);
    const plain = text(out);
    expect(plain).toContain("由规则条文生成");
    expect(plain).toContain(rc.degraded[rules.degradedReason!]);
    expect(plain).not.toContain("AI 措辞，条文由代码引入");
    expect(out).toMatchSnapshot();
  });

  it("预算用尽的降级说明是「今日解读额度已用完」", () => {
    expect(rc.degraded.budget).toContain("今日解读额度已用完");
  });

  it("流式态：显示已到的文字与光标，还没有依据标签", () => {
    let st = reduceStream(INITIAL_STREAM, { type: "start" });
    st = reduceStream(st, { type: "delta", data: { sectionKey: "overview", text: "雪团日主甲木，" } });
    st = reduceStream(st, { type: "delta", data: { sectionKey: "face", text: "观其毛色，" } });
    const out = html(<ReadingView state={st} copy={rc} />);
    expect(out).toContain("雪团日主甲木，");
    expect(out).toContain("命格总评");
    expect(out).toContain("caret"); // 光标在最近收到文字的那一节
    expect(out).not.toContain("data-basis");
    expect(out).not.toContain("year"); // 还没收到的节不画
  });
});

describe("面相芯片", () => {
  const baseProps = {
    copy: copy.result.features,
    photoCopy: copy.input.photo,
    photoErrors: copy.input.photoErrors,
    uploadError: null,
    vocab,
    loreCount: null,
    locked: false,
    onUpload: () => {},
    onSave: async () => null,
  };

  it("解读在写或已写好：面相只能看，不给改、补、传，也不再催着核对", () => {
    const out = html(<FeaturePanel {...baseProps} locked features={catFixtures.exact.features} recognizing={false} />);
    for (const f of catFixtures.exact.features.features) expect(text(out)).toContain(`${f.feature}：${f.value}`);
    expect(out).not.toContain("<button");
    expect(out).not.toContain('type="file"');
    expect(text(out)).toContain(copy.result.features.locked);
    expect(text(out)).not.toContain(copy.result.features.intro);
    expect(text(out)).not.toContain(copy.result.features.status.ok);
  });

  it("锁定且没有面相：不再提手选与补传", () => {
    const out = html(<FeaturePanel {...baseProps} locked features={null} recognizing={false} />);
    expect(out).not.toContain("<button");
    expect(out).not.toContain('type="file"');
    expect(text(out)).not.toContain(copy.result.features.noPhoto);
  });

  it("识别完整：芯片可点（按钮），写明可修改", () => {
    const out = html(<FeaturePanel {...baseProps} features={catFixtures.exact.features} recognizing={false} />);
    expect(text(out)).toContain("已识别，点一下可修改。");
    for (const f of catFixtures.exact.features.features) expect(text(out)).toContain(`${f.feature}：${f.value}`);
    expect(out).toContain("<button");
    expect(out).toContain("补选一项");
    // 展开收起按钮：有 aria-expanded，没有「弹出层」语义（展开的是行内表单，不是对话框）。名字就是行里的字（不另写 aria-label），来源说明在里面
    expect(out).toContain('aria-expanded="false"');
    expect(out).not.toContain("aria-haspopup");
    const row = out.match(/<button[^>]*class="feature-row"[^>]*>.*?<\/button>/)![0];
    expect(row).not.toContain("aria-label");
    expect(text(row)).toMatch(/^毛色：.+，(AI 识别|待核对|已手选)，修改$/);
  });

  it("识别状态挂在一直存在的 role=status 里：识别中有进度文字，识别完有状态文字，读屏才会播报", () => {
    const busyOut = html(<FeaturePanel {...baseProps} features={null} recognizing />);
    expect(busyOut).toMatch(/<div role="status"><span[^>]*>.*正在识别照片…/);
    const doneOut = html(<FeaturePanel {...baseProps} features={catFixtures.exact.features} recognizing={false} />);
    expect(doneOut).toMatch(/<div role="status"><p[^>]*data-testid="feature-status"/);
  });

  it("识别中：只显示进度，不显示旧芯片", () => {
    const out = html(<FeaturePanel {...baseProps} features={null} recognizing />);
    expect(text(out)).toContain("正在识别照片…");
    expect(out).not.toContain("data-testid=\"feature-status\"");
  });

  it("没有照片：提示可上传或手选，并给出上传入口", () => {
    const out = html(<FeaturePanel {...baseProps} features={null} recognizing={false} />);
    expect(text(out)).toContain("没有照片。可上传一张识别，也可直接手选");
    expect(text(out)).toContain("选择照片");
  });

  it("照片被拒：逐条写出原因，仍可手选、可换照片", () => {
    const out = html(<FeaturePanel {...baseProps} features={featuresRejectedFixture} recognizing={false} />);
    const plain = text(out);
    expect(plain).toContain("这张照片不合适");
    expect(plain).toContain(copy.result.features.reasons.multiple_subjects);
    expect(plain).toContain(copy.result.features.reasons.blurry);
    expect(plain).toContain("补选一项");
    expect(plain).toContain("换一张照片");
  });

  it("手选兜底（manual、没有任何特征）：说明可不选直接解读", () => {
    const out = html(<FeaturePanel {...baseProps} features={featuresEmptyFixture} recognizing={false} />);
    expect(text(out)).toContain("不选也可直接解读");
  });

  it("把握不大的识别结果标「待核对」；用户手选的标「已手选」", () => {
    const features = {
      ...catFixtures.exact.features,
      features: [
        { feature: "毛色", value: "纯白", confidence: 0.4, source: "model" as const },
        { feature: "眼色", value: "金", confidence: 1, source: "user" as const },
      ],
    };
    const plain = text(html(<FeaturePanel {...baseProps} features={features} recognizing={false} />));
    expect(plain).toContain("毛色：纯白");
    expect(plain).toContain("待核对");
    expect(plain).toContain("已手选");
  });

  it("没有词表时芯片只展示、不可点，也没有「补选」", () => {
    const out = html(<FeaturePanel {...baseProps} vocab={null} features={catFixtures.exact.features} recognizing={false} />);
    expect(out).not.toContain("补选一项");
    expect(out).not.toMatch(/<button[^>]*aria-expanded/);
  });

  it("命中条文数", () => {
    const out = html(<FeaturePanel {...baseProps} loreCount={3} features={catFixtures.exact.features} recognizing={false} />);
    expect(text(out)).toContain("已命中 3 条古籍条文。");
  });
});
