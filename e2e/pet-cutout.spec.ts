import { expect, test, type Browser } from "@playwright/test";

// 抠图的推理线程在生产构建里能跑起来：本站的运行时和模型、只给 worker 目录放开的 wasm 策略、零外域请求。
test("抠图线程在内容安全策略下跑通，页面本身的策略不放宽", async ({ page, request }) => {
  const worker = await request.get("/pet-cutout/v1/worker.js");
  expect(worker.headers()["content-security-policy"]).toContain("'wasm-unsafe-eval'");
  const home = await request.get("/");
  expect(home.headers()["content-security-policy"]).not.toContain("wasm-unsafe-eval");

  const outside: string[] = [];
  const base = new URL(home.url()).origin;
  page.context().on("request", (r) => {
    if (!r.url().startsWith(base) && !/^(blob|data):/.test(r.url())) outside.push(r.url());
  });
  await page.goto("/");

  const result = await page.evaluate(
    () =>
      new Promise<{ length?: number; error?: string }>((resolve) => {
        const w = new Worker("/pet-cutout/v1/worker.js");
        w.onerror = (e) => resolve({ error: e.message || "worker error" });
        w.onmessage = (e) => resolve({ length: e.data.mask?.length, error: e.data.error });
        w.postMessage({ id: 1, input: new Float32Array(3 * 320 * 320) });
      }),
  );
  expect(result.error).toBeUndefined();
  expect(result.length).toBe(320 * 320);
  expect(outside).toEqual([]);
});

// 推理之后的后处理（导向滤波等）在专用线程里跑，不占主线程；线程出不了力时退回主线程，两条路抠出的图必须逐字节相同。
// 这里用真模型：把站内的一只抠好的猫贴在渐变底上当“照片”，选图后读本机存下的 PNG。
type Run = { kind: string; width: number; height: number; hash: string; attempts: string[]; blocked: number; scripts: string[]; outside: string[] };

async function cutOnce(browser: Browser, baseURL: string, blockPostWorker: boolean): Promise<Run> {
  const context = await browser.newContext({ baseURL });
  try {
    const page = await context.newPage();
    const scripts: string[] = [];
    const outside: string[] = [];
    // 失败时要看得到页面里发生了什么（哪个浏览器、卡在推理还是后处理），不然只剩一个超时
    const log: string[] = [];
    const t0 = Date.now();
    const stamp = (what: string) => {
      const line = `+${Date.now() - t0}ms ${what}`;
      log.push(line);
      // 同时打到测试进程的输出：整条超时时 catch 来不及跑，CI 日志里至少看得到停在哪一步
      console.log(`[抠图 e2e ${blockPostWorker ? "主线程" : "专用线程"}] ${line}`);
    };
    page.on("console", (m) => stamp(`console.${m.type()}: ${m.text().slice(0, 300)}`));
    page.on("pageerror", (e) => stamp(`pageerror: ${e.message.slice(0, 300)}`));
    page.on("request", (r) => {
      if (/turbopack-worker/.test(r.url())) scripts.push(new URL(r.url()).pathname);
      if (!r.url().startsWith(baseURL) && !/^(blob|data):/.test(r.url())) outside.push(r.url());
    });
    await page.addInitScript((block) => {
      const w = window as unknown as { __attempts: string[]; __blocked: number };
      w.__attempts = [];
      w.__blocked = 0;
      const Native = window.Worker;
      window.Worker = class extends Native {
        constructor(url: string | URL, options?: WorkerOptions) {
          w.__attempts.push(new URL(String(url), location.href).pathname);
          if (block && String(url).includes("/_next/")) {
            w.__blocked++;
            throw new Error("Worker 被拦下");
          }
          super(url, options);
        }
      };
    }, blockPostWorker);
    await page.goto("/cat");
    stamp("页面已加载");

    const bytes = await page.evaluate(async () => {
      const cat = new Image();
      cat.src = "/pets/cat/ginger-kitten-v2.webp";
      await cat.decode();
      const c = document.createElement("canvas");
      c.width = 640;
      c.height = 480;
      const ctx = c.getContext("2d")!;
      const sky = ctx.createLinearGradient(0, 0, 640, 480);
      sky.addColorStop(0, "#6fa8dc");
      sky.addColorStop(1, "#dfe7ee");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, 640, 480);
      const h = 380;
      ctx.drawImage(cat, 320 - (cat.naturalWidth * h) / cat.naturalHeight / 2, 480 - h, (cat.naturalWidth * h) / cat.naturalHeight, h);
      const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), "image/jpeg", 0.92));
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    stamp("测试图已生成");
    await page.getByTestId("photo-input").setInputFiles({ name: "cat.jpg", mimeType: "image/jpeg", buffer: Buffer.from(bytes) });
    stamp("选了照片");
    try {
      await expect(page.getByTestId("pet-note").getByRole("button", { name: "换回默认的猫" })).toBeVisible({ timeout: 120_000 });
    } catch (e) {
      const note = await page.getByTestId("pet-note").innerText({ timeout: 2000 }).catch(() => "（取不到 pet-note）");
      throw new Error(`${blockPostWorker ? "主线程后处理" : "专用线程后处理"}的那一遍没有抠完。pet-note：${note}\n页面日志：\n${log.join("\n")}\n${String(e)}`);
    }
    stamp("抠完");

    // 读画面上那张换进去的猫（blob: 地址的 <img>）的像素，不读 IndexedDB：Playwright 的 WebKit 里存不进 Blob，
    // 而这条要比的是抠出来的图本身；存进本机的那一段由 e2e/own-pet.spec.ts 在 Chromium 里覆盖
    const figure = page.locator(".pet[data-own]").first();
    const kind = (await figure.getAttribute("data-own"))!;
    const saved = await figure.locator("img").evaluate(async (img: HTMLImageElement) => {
      // 页面的内容安全策略不让 fetch(blob:)，所以画到画布上比解码后的像素（PNG 字节相同，解码出的像素一定相同）
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const digest = await crypto.subtle.digest("SHA-256", ctx.getImageData(0, 0, canvas.width, canvas.height).data);
      return { width: img.naturalWidth, height: img.naturalHeight, hash: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("") };
    });
    stamp(`读到换进画里的猫（${kind}，${saved.width}×${saved.height}）`);
    const { attempts, blocked } = await page.evaluate(() => {
      const w = window as unknown as { __attempts: string[]; __blocked: number };
      return { attempts: w.__attempts, blocked: w.__blocked };
    });
    return { ...saved, kind, attempts, blocked, scripts, outside };
  } finally {
    await context.close();
  }
}

test("抠图后处理在专用线程里跑，线程被拦下时退回主线程，两条路抠出的图逐字节相同", async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const viaWorker = await cutOnce(browser, baseURL!, false);
  expect(viaWorker.kind, "真模型要能把这张抠出来，否则下面比的是方形照片").toBe("cutout");
  // 推理线程（固定地址）和后处理线程（打包出的同源脚本）各开一个，都只请求本域名
  expect(viaWorker.attempts).toContain("/pet-cutout/v1/worker.js");
  expect(viaWorker.attempts.some((p) => /^\/_next\/static\/chunks\/turbopack-worker-.*\.js$/.test(p))).toBe(true);
  expect(viaWorker.scripts.length).toBeGreaterThan(0);
  expect(viaWorker.blocked).toBe(0);
  expect(viaWorker.outside).toEqual([]);

  const viaMain = await cutOnce(browser, baseURL!, true);
  expect(viaMain.blocked, "后处理线程确实被拦下了").toBeGreaterThan(0);
  expect(viaMain.scripts).toEqual([]);
  expect(viaMain.kind).toBe("cutout");
  expect([viaMain.width, viaMain.height, viaMain.hash]).toEqual([viaWorker.width, viaWorker.height, viaWorker.hash]);
});
