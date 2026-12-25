import { expect, test, type Page } from "@playwright/test";

/** 每次换页的方向、伪元素上的动画（「伪元素 动画名」）、页头那一组的高度（没有单独成组时是 auto） */
interface TurnLog {
  turns: { turn: string | undefined; animations: string[]; header: string }[];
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
            header: getComputedStyle(document.documentElement, "::view-transition-group(site-header)").height,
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

/** 让过渡停在半路，直到有人把它翻完：要在「翻到一半」时做的事，不用和时钟赛跑 */
async function holdTransitions(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const start = document.startViewTransition?.bind(document);
    if (!start) return;
    document.startViewTransition = ((arg: ViewTransitionUpdateCallback) => {
      const transition = start(arg);
      transition.ready.then(
        () => {
          for (const a of document.getAnimations()) if ((a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith("::view-transition")) a.pause();
          document.documentElement.dataset.held = "";
          transition.finished.finally(() => delete document.documentElement.dataset.held);
        },
        () => {},
      );
      return transition;
    }) as typeof document.startViewTransition;
  });
}

/** 让过渡停在准备阶段：新页面已经换进来，但动画还没开始（慢机器上等字体就是这样），直到有人按后退 */
async function stallTransitions(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const start = document.startViewTransition?.bind(document);
    if (!start) return;
    const popped = new Promise<void>((resolve) => window.addEventListener("popstate", () => setTimeout(resolve, 100), { once: true }));
    document.startViewTransition = ((arg: { update: () => unknown }) =>
      start({
        ...arg,
        update: async () => {
          await arg.update();
          await popped;
        },
      } as unknown as ViewTransitionUpdateCallback)) as typeof document.startViewTransition;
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
  // 页头单独成组，而且那一组没有动画
  for (const t of [next, back]) {
    expect(t.header).toMatch(/^\d+(\.\d+)?px$/);
    expect(t.animations.filter((a) => a.includes("site-header"))).toEqual([]);
  }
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

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test.describe(`后退的时机（${reducedMotion === "reduce" ? "减少动效" : "平时"}）`, () => {
    test.use({ contextOptions: { reducedMotion } });

    // 过渡先准备、再开动、最后散场，每一段里 React 和浏览器的状态都不同。结果不该看时机，所以不同时刻各试一次
    test("点开后不管隔多久按后退，都当场往回翻，滚动位置还在", async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/cat/lore");
      await expect(page.getByTestId("lore-item").nth(20)).toBeVisible();
      for (const delay of [0, 4, 8, 16, 30, 60, 300, 620]) {
        await page.getByTestId("lore-item").nth(20).scrollIntoViewIfNeeded();
        const top = await page.evaluate(() => window.scrollY);
        // 计时放在页面里做，从地址变的那一刻算起；经过 Playwright 来回一趟就太慢了
        await page.evaluate(async (delay) => {
          document.querySelectorAll<HTMLElement>("[data-testid=lore-item]")[20].click();
          while (window.location.pathname === "/cat/lore") await new Promise((resolve) => setTimeout(resolve));
          if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
          const popped = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
          window.history.back();
          await popped;
        }, delay);
        const when = `隔 ${delay} 毫秒`;
        await expect(page.locator(".page-turn"), when).toHaveAttribute("data-turn", "back");
        await expect(page.getByTestId("lore-book").first(), when).toBeVisible();
        await expect.poll(() => page.evaluate(() => window.scrollY), when).toBe(top);
      }
      expect(errors).toEqual([]);
    });
  });
}

for (const viaContents of [false, true]) {
  test(`刚点开、还没翻起来就按后退：当场往回翻${viaContents ? "（先用过页内目录）" : "，滚动位置还在"}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await stallTransitions(page);
    await page.goto("/cat/lore");
    if (viaContents) {
      await page.getByRole("navigation", { name: "按书与门类跳转" }).getByRole("link").nth(2).click();
      await expect(page).toHaveURL(/#/);
    }
    const row = page.getByTestId("lore-item").nth(20);
    await row.scrollIntoViewIfNeeded();
    const top = await page.evaluate(() => window.scrollY);
    await row.click();
    await expect(page).toHaveURL(/\/cat\/lore\/.+/);

    await page.goBack();
    await expect(page).toHaveURL(/\/cat\/lore(#.*)?$/);
    await expect(page.locator(".page-turn")).toHaveAttribute("data-turn", "back");
    await expect(page.getByTestId("lore-book").first()).toBeVisible();
    // 地址里带着锚点时，浏览器自己会回到那一节的开头，不归这里管
    if (!viaContents) await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(top);
    expect(errors).toEqual([]);
  });
}

test("翻到一半按下：立刻翻完，接着就能点", async ({ page }) => {
  await holdTransitions(page);
  await page.goto("/cat");
  await page.getByRole("banner").getByRole("link", { name: "古籍" }).click();
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-held");

  await page.mouse.move(5, 300);
  await page.mouse.down();
  await expect(html).not.toHaveAttribute("data-held");
  await page.mouse.up();
  await page.getByRole("banner").getByRole("link", { name: "起盘" }).click();
  await expect(page).toHaveURL(/\/cat$/);
});

test("翻到一半按后退：旧的那次收掉，往回翻", async ({ page }) => {
  await holdTransitions(page);
  await page.goto("/cat");
  await page.getByRole("banner").getByRole("link", { name: "古籍" }).click();
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-held");
  await page.goBack();
  await expect(page.locator(".page-turn")).toHaveAttribute("data-turn", "back");
  await expect(html).not.toHaveAttribute("data-held");
  await expect(page.locator("#field-name")).toBeVisible();
});

test("翻到一半又点了一处再按后退：直接回到上一页，历史记录不乱", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await holdTransitions(page);
  await page.goto("/cat");
  await page.getByRole("banner").getByRole("link", { name: "古籍" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-held");
  // 过渡期间鼠标点不到页面，用脚本点；React 会压着这一次，等上一次翻完
  await page.getByRole("contentinfo").getByRole("link", { name: "关于本站" }).evaluate((a: HTMLAnchorElement) => a.click());
  await page.waitForTimeout(300);
  await page.goBack();
  await expect(page.locator("#field-name")).toBeVisible();
  await expect(page).toHaveURL(/\/cat$/);
  await expect(page.locator(".page-turn")).toHaveAttribute("data-turn", "back");

  await page.goForward();
  await expect(page).toHaveURL(/\/cat\/lore$/);
  await expect(page.getByTestId("lore-item").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("用过页内目录之后，从条目页按后退，页面跟着地址回去", async ({ page }) => {
  await page.goto("/cat/lore");
  await page.getByRole("navigation", { name: "按书与门类跳转" }).getByRole("link").nth(2).click();
  await expect(page).toHaveURL(/#/);
  await page.getByTestId("lore-item").nth(12).click();
  await expect(page).toHaveURL(/\/cat\/lore\/.+/);
  await page.goBack();
  await expect(page).toHaveURL(/\/cat\/lore#/);
  await expect(page.getByTestId("lore-book").first()).toBeVisible();
  await expect(page.locator(".page-turn")).toHaveAttribute("data-turn", "back");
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
  const question = page.getByTestId("quiz-question");
  const motion = () =>
    question.getByRole("heading").evaluate((h) => {
      const style = getComputedStyle(h);
      return { name: style.animationName, from: Math.sign(parseFloat(style.getPropertyValue("--from"))) };
    });
  await question.getByTestId("quiz-option").first().click();
  await expect(question).toContainText("第 2 题");
  expect(await motion()).toEqual({ name: "quiz-step", from: 1 });
  await question.getByRole("button", { name: "上一题" }).click();
  await expect(question).toContainText("第 1 题");
  expect(await motion()).toEqual({ name: "quiz-step", from: -1 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
