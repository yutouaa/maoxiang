import { expect, test, type Page } from "@playwright/test";

/** 每次换页用到的动画：过渡里的伪元素写成「伪元素 动画名」，后备的那张绢写成「sheet 动画名」 */
interface TurnLog {
  turns: { turn: string | undefined; animations: string[] }[];
}

/** 过渡一开始就记下方向与各个伪元素上的动画，不用赶在它结束前去看 */
async function recordTransitions(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const log: TurnLog = { turns: [] };
    Object.assign(window, { turnLog: log });
    const start = document.startViewTransition?.bind(document);
    if (!start) return;
    document.startViewTransition = ((arg: ViewTransitionUpdateCallback) => {
      const transition = start(arg);
      transition.ready.then(
        () =>
          log.turns.push({
            turn: document.documentElement.dataset.turn,
            animations: document.getAnimations().flatMap((a) => {
              const pseudo = (a.effect as KeyframeEffect | null)?.pseudoElement;
              return pseudo?.startsWith("::view-transition") && a instanceof CSSAnimation ? [`${pseudo} ${a.animationName}`] : [];
            }),
          }),
        () => {},
      );
      return transition;
    }) as typeof document.startViewTransition;
  });
}

const transitions = (page: Page) => page.evaluate(() => (window as unknown as { turnLog: TurnLog }).turnLog.turns);

/** 后备的那张绢此刻有没有在动 */
const sheetTurn = (page: Page) => page.locator(".page-turn").getAttribute("data-turn");

test("点链接：去下一页往后展，回上级往前收，页头不动", async ({ page }) => {
  await recordTransitions(page);
  await page.goto("/cat/lore");
  await page.getByTestId("lore-item").first().click();
  await expect(page).toHaveURL(/\/cat\/lore\/.+/);
  await expect.poll(async () => (await transitions(page)).length).toBe(1);
  await page.getByRole("banner").getByRole("link", { name: "起盘" }).click();
  await expect(page).toHaveURL(/\/cat$/);
  await expect.poll(async () => (await transitions(page)).length).toBe(2);

  const [next, back] = await transitions(page);
  expect(next.turn).toBe("next");
  expect(next.animations).toEqual(expect.arrayContaining(["::view-transition-old(root) turn-under-out", "::view-transition-new(root) turn-over-in", "::view-transition-group(page-turn) turn-band"]));
  expect(back.turn).toBe("back");
  expect(back.animations).toEqual(expect.arrayContaining(["::view-transition-old(root) turn-over-out", "::view-transition-new(root) turn-under-in", "::view-transition-group(page-turn) turn-band-back"]));
  expect([...next.animations, ...back.animations].filter((a) => a.includes("site-header"))).toEqual([]);
  // 有过渡时不再叠一张绢
  expect(await sheetTurn(page)).toBeNull();
});

test("首页与物种页之间也翻页", async ({ page }) => {
  await recordTransitions(page);
  await page.goto("/");
  await page.locator(".hero").getByRole("link").first().click();
  await expect(page).toHaveURL(/\/cat$/);
  await expect.poll(async () => (await transitions(page)).map((t) => t.turn)).toEqual(["next"]);
  await page.getByRole("banner").getByRole("link", { name: "毛相" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(async () => (await transitions(page)).map((t) => t.turn)).toEqual(["next", "back"]);
});

test("浏览器的后退、前进：方向相反，回到原来滚到的位置，翻完什么都不留下", async ({ page }) => {
  await page.goto("/cat/lore");
  const row = page.getByTestId("lore-item").nth(20);
  await row.scrollIntoViewIfNeeded();
  const top = await page.evaluate(() => window.scrollY);
  expect(top).toBeGreaterThan(0);
  await row.click();
  await expect(page).toHaveURL(/\/cat\/lore\/.+/);

  // 不等上一次翻完就按后退，也得按后退的方向走
  await page.goBack();
  await expect(page).toHaveURL(/\/cat\/lore$/);
  await expect(page.locator(".page-turn")).toHaveAttribute("data-turn", "back");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(top);

  await page.goForward();
  await expect(page).toHaveURL(/\/cat\/lore\/.+/);
  await expect(page.locator(".page-turn")).toHaveAttribute("data-turn", "next");

  // 动画走完，那张绢与红绫都在屏幕外，页面没有被撑出横向滚动
  await page.evaluate(() => Promise.all(document.querySelector(".page-turn")!.getAnimations({ subtree: true }).map((a) => a.finished)));
  const left = await page.evaluate(() => {
    const sheet = getComputedStyle(document.querySelector(".page-turn")!, "::before");
    return { x: new DOMMatrix(sheet.transform).e, width: parseFloat(sheet.width), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  expect(left.width).toBeGreaterThan(0);
  expect(left.x).toBeCloseTo(-left.width, 0);
  expect(left.overflow).toBeLessThanOrEqual(0);
});

test("翻页途中照样能点：接着去下一处", async ({ page }) => {
  await page.goto("/cat");
  const nav = page.getByRole("contentinfo").getByRole("link", { name: "关于本站" });
  await page.getByRole("banner").getByRole("link", { name: "古籍" }).click();
  await expect(page).toHaveURL(/\/cat\/lore$/);
  await nav.click();
  await expect(page).toHaveURL(/\/cat\/about$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/cat\/lore$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("系统手势自带了返回动画时不再叠一层", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(PopStateEvent.prototype, "hasUAVisualTransition", { get: () => true }));
  await page.goto("/cat");
  await page.getByRole("banner").getByRole("link", { name: "古籍" }).click();
  await expect(page).toHaveURL(/\/cat\/lore$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/cat$/);
  await expect(page.locator("html")).toHaveAttribute("data-turn", "back");
  expect(await sheetTurn(page)).toBeNull();
});

test.describe("减少动效", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("直接换页：没有滑动，后退时也没有那张绢", async ({ page }) => {
    await recordTransitions(page);
    await page.goto("/cat");
    await page.getByRole("banner").getByRole("link", { name: "古籍" }).click();
    await expect(page).toHaveURL(/\/cat\/lore$/);
    await expect.poll(async () => (await transitions(page)).length).toBe(1);
    expect((await transitions(page))[0].animations).toEqual([]);
    await page.goBack();
    await expect(page).toHaveURL(/\/cat$/);
    await expect(page.locator(".page-turn")).toHaveAttribute("data-turn", "back");
    expect(await page.evaluate(() => getComputedStyle(document.querySelector(".page-turn")!, "::before").content)).toBe("none");
  });
});

test("测验换题：下一题从右边来，上一题从左边来", async ({ page }) => {
  await page.goto("/cat/quiz");
  await page.locator("form button[type=submit]").click();
  const question = page.getByTestId("quiz-question").locator("[data-turn]");
  await expect(question).toHaveAttribute("data-turn", "next");
  await page.getByTestId("quiz-option").first().click();
  await expect(page.getByTestId("quiz-question")).toContainText("第 2 题");
  await expect(question).toHaveAttribute("data-turn", "next");
  await page.getByTestId("quiz-question").getByRole("button", { name: "上一题" }).click();
  await expect(page.getByTestId("quiz-question")).toContainText("第 1 题");
  await expect(question).toHaveAttribute("data-turn", "back");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
