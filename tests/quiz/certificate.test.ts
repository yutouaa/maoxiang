import { describe, expect, test, vi } from "vitest";
import sharp from "sharp";
import { renderCertificate, type CertificateModel } from "@/lib/card/cert";
import { MAX_RENDER_QUEUE, Semaphore, WindowLimiter } from "@/lib/card/limit";
import { createContentSafety } from "@/lib/platform/safety";
import { certificateLimits, handleCertificateRequest, type CertificateDeps } from "@/lib/quiz/certificate-handler";
import { chineseDate } from "@/lib/quiz/date";
import { loadQuiz } from "@/lib/quiz/load";
import { placePet, CERT_SCENE, CARD_WIDTH } from "@/lib/card/geometry";
import { loadPortraits } from "@/lib/portraits";

const answers = Array(12).fill(0);
const png = { png: Buffer.from("png"), overflows: [] };

function deps(patch: Partial<CertificateDeps> = {}): CertificateDeps {
  return {
    ...certificateLimits(),
    loadQuiz,
    safety: createContentSafety(),
    requireLogin: false,
    isSignedIn: () => false,
    now: () => new Date("2026-12-21T17:00:00Z"),
    render: vi.fn(async () => png),
    env: {},
    ...patch,
  };
}

const post = (body: unknown, species = "cat", d = deps(), type = "application/json") =>
  handleCertificateRequest(
    new Request(`http://localhost:3000/api/${species}/quiz/card`, { method: "POST", headers: { "content-type": type }, body: typeof body === "string" ? body : JSON.stringify(body) }),
    species,
    d,
  );

const rendered = (d: CertificateDeps) => vi.mocked(d.render!).mock.calls[0][0] as CertificateModel;

describe("出认定书接口", () => {
  test("正常出图：服务端按答案重算，二维码指向测试页，日期按上海", async () => {
    const d = deps();
    const res = await post({ name: " 团子 ", answers, title: "伪造的称号" }, "cat", d);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(rendered(d)).toMatchObject({ name: "团子", title: "巡宅总管", code: "ESTJ", tag: "e 猫", dateText: "二〇二六年十二月二十二日", url: "http://localhost:3000/cat/quiz" });
  });

  test("全选后一项：i 猫，四个维度各给胜出的一端", async () => {
    const d = deps();
    await post({ answers: Array(12).fill(1) }, "cat", d);
    expect(rendered(d)).toMatchObject({ tag: "i 猫" });
    expect(rendered(d).axes[0]).toEqual({ label: "社交", pole: "独处" });
  });

  test("落款日期写汉字", () => {
    expect(chineseDate({ year: 2027, month: 1, day: 1 })).toBe("二〇二七年一月一日");
    expect(chineseDate({ year: 2026, month: 10, day: 20 })).toBe("二〇二六年十月二十日");
    expect(chineseDate({ year: 2026, month: 11, day: 31 })).toBe("二〇二六年十一月三十一日");
  });

  test("没给名字用题库里的缺省称呼", async () => {
    const d = deps();
    await post({ answers }, "cat", d);
    expect(rendered(d).name).toBe("主子");
  });

  test.each([
    ["答案少一题", { answers: answers.slice(1) }],
    ["名字超过 12 个字", { name: "一".repeat(13), answers }],
    ["名字里有网址", { name: "a.com", answers }],
    ["名字不是字符串", { name: 1, answers }],
    ["不是 JSON", "{"],
  ])("%s → 400，不出图", async (_label, body) => {
    const d = deps();
    const res = await post(body, "cat", d);
    expect(res.status).toBe(400);
    expect(d.render).not.toHaveBeenCalled();
  });

  test("必须是 application/json", async () => {
    expect((await post({ answers }, "cat", deps(), "text/plain")).status).toBe(400);
  });

  test("请求体超过 2 KB → 400", async () => {
    expect((await post({ answers, name: "x".repeat(4000) })).status).toBe(400);
  });

  test("没有题库的物种 → 404", async () => {
    expect((await post({ answers }, "nope")).status).toBe(404);
  });

  test("超过限流 → 429 带 Retry-After", async () => {
    const d = deps({ limiter: new WindowLimiter(1, 60_000) });
    expect((await post({ answers }, "cat", d)).status).toBe(200);
    const res = await post({ answers }, "cat", d);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBeTruthy();
  });

  test("渲染排队有界：等名额的已有一队就回 503 + Retry-After，不再排，也不占限流额度", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const limiter = new WindowLimiter(1000, 60_000);
    const take = vi.spyOn(limiter, "take");
    const d = deps({ limiter, semaphore: new Semaphore(1), render: vi.fn(async () => (await gate, png)) });
    const accepted = Array.from({ length: MAX_RENDER_QUEUE + 1 }, () => post({ answers }, "cat", d));
    await vi.waitFor(() => expect(d.semaphore.waiting).toBe(MAX_RENDER_QUEUE));
    const refused = await post({ answers }, "cat", d);
    expect(refused.status).toBe(503);
    expect(refused.headers.get("retry-after")).toBeTruthy();
    expect((await refused.json()).error.message).toContain("请稍后再试");
    expect(take).toHaveBeenCalledTimes(MAX_RENDER_QUEUE + 1);
    release();
    expect((await Promise.all(accepted)).map((r) => r.status)).toEqual(Array(MAX_RENDER_QUEUE + 1).fill(200));
  });

  test("客户端断开：排队时断开的不出图；一来就断开的连限流额度都不扣", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const limiter = new WindowLimiter(1000, 60_000);
    const take = vi.spyOn(limiter, "take");
    const d = deps({ limiter, semaphore: new Semaphore(1), render: vi.fn(async () => (await gate, png)) });
    const send = (ctl: AbortController) =>
      handleCertificateRequest(
        new Request("http://localhost:3000/api/cat/quiz/card", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ answers }), signal: ctl.signal }),
        "cat",
        d,
      );
    const first = send(new AbortController());
    await vi.waitFor(() => expect(d.render).toHaveBeenCalledTimes(1));
    const ctl = new AbortController();
    const queued = send(ctl);
    await vi.waitFor(() => expect(d.semaphore.waiting).toBe(1));
    ctl.abort();
    release();
    expect((await first).status).toBe(200);
    expect((await queued).status).toBe(499);
    expect(d.render).toHaveBeenCalledTimes(1);

    const gone = new AbortController();
    gone.abort();
    const takes = take.mock.calls.length;
    expect((await send(gone)).status).toBe(499);
    expect(take.mock.calls.length).toBe(takes);
    expect(d.render).toHaveBeenCalledTimes(1);
  });

  test("登录开关打开：没登录 401，登录了照常出图", async () => {
    expect((await post({ answers }, "cat", deps({ requireLogin: true }))).status).toBe(401);
    expect((await post({ answers }, "cat", deps({ requireLogin: true, isSignedIn: async () => true }))).status).toBe(200);
  });

  test("换物种只补数据：狗桩也能出认定书", async () => {
    const d = deps();
    const res = await post({ answers: [0, 1, 0, 1] }, "fixture-dog", d);
    expect(res.status).toBe(200);
    expect(rendered(d)).toMatchObject({ species: "fixture-dog", code: "ENTP", tag: "e 狗" });
  });
});

describe("认定书版面", () => {
  test("16 型、12 字长名都不溢出，尺寸 1080×1440", async () => {
    const quiz = loadQuiz("cat")!;
    for (const [code, type] of Object.entries(quiz.types)) {
      const side = code.startsWith("E") ? 0 : 1;
      const { png: image, overflows } = await renderCertificate({
        species: "cat",
        name: "阿橘大王喵喵喵喵喵喵喵",
        brand: quiz.copy.certificateBrand,
        heading: quiz.copy.certificateTitle,
        leadBefore: "兹认定",
        leadAfter: "为",
        scan: quiz.copy.scan,
        serialLabel: quiz.copy.serial,
        note: quiz.copy.certificateNote,
        title: type.title,
        code,
        tag: quiz.axes[0].tags![side],
        comment: type.comment,
        axes: quiz.axes.map((a) => ({ label: a.label, pole: a.poles[1] })),
        serial: "0123ABCD",
        dateText: "二〇二六年十二月二十二日",
        url: "https://example.invalid/cat/quiz",
      });
      expect(overflows, code).toEqual([]);
      const meta = await sharp(image).metadata();
      expect([meta.width, meta.height]).toEqual([1080, 1440]);
    }
  }, 60_000);
});

describe("认定书上的猫", () => {
  test("每种花色的默认照片：头顶不压过标题，身子伸到底板下面，左右不出画", () => {
    const certificate = loadPortraits("cat")!.certificate!;
    expect(certificate.coats.map((c) => c.group)).toContain(certificate.default);
    for (const { group, photo } of certificate.coats) {
      const at = placePet(photo.width, photo.height);
      expect(at.y, group).toBeGreaterThanOrEqual(CERT_SCENE.pet.top);
      expect(at.y + at.height, group).toBeGreaterThan(CERT_SCENE.panelTop);
      expect(at.x, group).toBeGreaterThanOrEqual(0);
      expect(at.x + at.width, group).toBeLessThanOrEqual(CARD_WIDTH);
    }
  });

  test("很扁和很窄的抠图也摆得下", () => {
    for (const [w, h] of [[1280, 300], [200, 1280], [40, 40]]) {
      const at = placePet(w, h);
      expect(at.width).toBeLessThanOrEqual(CERT_SCENE.pet.maxWidth);
      expect(at.y + at.height).toBeGreaterThan(CERT_SCENE.panelTop);
    }
  });
});
