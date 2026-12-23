import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Chip from "@/components/ui/Chip";
import Choice from "@/components/ui/Choice";
import Divider from "@/components/ui/Divider";
import InkLoader from "@/components/ui/InkLoader";
import Notice from "@/components/ui/Notice";
import PageShell from "@/components/ui/PageShell";
import Seal from "@/components/ui/Seal";

const html = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("基础组件", () => {
  it("印章对读屏隐藏", () => {
    expect(html(<Seal char="相" />)).toContain('aria-hidden="true"');
  });

  it("标签是静态文字；选项是按钮并带按下状态", () => {
    expect(html(<Chip>三色</Chip>)).toMatch(/^<span/);
    const btn = html(
      <Choice onClick={() => {}} pressed>
        可选
      </Choice>,
    );
    expect(btn).toMatch(/^<button type="button"/);
    expect(btn).toContain('aria-pressed="true"');
  });

  it("卡片：标题与区块用 aria-labelledby 关联", () => {
    const out = html(
      <Card id="chart" title="盘面">
        内容
      </Card>,
    );
    expect(out).toContain('aria-labelledby="chart-title"');
    expect(out).toContain('id="chart-title"');
  });

  it("分隔线：带字时是 separator", () => {
    expect(html(<Divider glyph="◆" />)).toContain('role="separator"');
    expect(html(<Divider />)).toMatch(/^<hr/);
  });

  it("加载态：loading 的按钮被禁用并标 aria-busy", () => {
    const out = html(<Button loading>生成</Button>);
    expect(out).toContain("disabled");
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain("ink-drop");
  });

  it("加载态：墨滴带 label 时是 status", () => {
    expect(html(<InkLoader label="推演中" />)).toContain('role="status"');
    expect(html(<InkLoader />)).not.toContain("role=");
  });

  it("提示条：error 立即播报，其余为 status", () => {
    expect(html(<Notice tone="error">出错了</Notice>)).toContain('role="alert"');
    expect(html(<Notice>提示</Notice>)).toContain('role="status"');
  });

  it("页面骨架：有跳到正文、main 锚点、页脚免责短句；有物种时页脚给出信息页入口", () => {
    const out = html(
      <PageShell species="x" speciesLabel="某物种">
        正文
      </PageShell>,
    );
    expect(out).toContain('href="#main"');
    expect(out).toContain('id="main"');
    expect(out).toContain("仅供娱乐");
    expect(out).toContain('href="/x/about"');
    expect(out).toContain('href="/x/legal"');
  });
});
