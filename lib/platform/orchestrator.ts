import { createHash, timingSafeEqual } from "node:crypto";
import { nanoid } from "nanoid";
import {
  ContractError,
  isModelError,
  MAX_PHOTO_BYTES,
  PHOTO_ACCEPTED_TYPES,
  SCHEMA_VERSION,
  chartSchema,
  type ChartJSON,
  checkPetInputAgainstClock,
  checkReadingInvariants,
  featuresEditRequestSchema,
  featuresSchema,
  petInputSchema,
  readingSchema,
  resultPath,
  streamEventSchema,
  type ChartEngine,
  type Clock,
  type ContentSafety,
  type CreateReadingResponse,
  type DegradeReason,
  type FeatureItem,
  type FeaturesEditResponse,
  type FeaturesJSON,
  type LoreMatcher,
  type LoreResult,
  type PhotoInput,
  type PhotoReason,
  type ReadingJSON,
  type ReadingRecord,
  type ReadingWriter,
  type StreamEvent,
  type VisionAdapter,
} from "@/lib/contracts";
import type { ClaimItem, ClaimResultItem, ReadingSummary } from "@/lib/auth/api-paths";
import { tryGetSpeciesPack } from "@/lib/species";
import { RateLimitedError } from "./errors";
import { buildFallbackReading } from "./fallback-reading";
import { flowChange, hasChange, replaceFlowSections, type FlowChange } from "./flow-refresh";
import { modelCorrections } from "./feature-edits";
import { openBudget, openCredits, openGuard, type AdmitKind, type BudgetBreaker, type CreditGate, type RequestGuard } from "./guards";
import { nullLogger, type Logger } from "./log";
import type { ReadingStore, StoredReading } from "./store";

/**
 * 编排层：把排盘、照片、古籍匹配、解读、安全、存储串成 API 要的几个动作。
 * 不依赖任何具体实现，只依赖 lib/contracts 里的接口；没有 HTTP，路由只负责把请求翻成这里的调用。
 *
 * 不变量：
 * - 模型或写作器的任何失败都以「盘面加条文加降级标记」结束，不返回 5xx；
 * - 写作器给的 reading 必须通过 schema 与引文不变式才会发给前端，否则换成兜底的规则版；
 * - 生日只在创建时用于排盘，不落库；照片只在内存里传给看图适配器；
 * - 草稿只有起盘的人能动（传照片、改特征、生成解读），编号会随分享链接流出去，光有编号不算数；
 * - 点数在调模型之前扣，存下完整的 AI 解读才算用掉，没写成就退回；
 *   看到了 AI 写的正文再断开的，每个账号每天只退一次（见 CreditGate.settleCut）。
 */

export interface RequestContext {
  /** 请求方标识（已哈希），用于限流计数。 */
  client: string;
  signal?: AbortSignal;
  /** 已登录的账号 id：创建结果时据此把结果归到账号名下，改草稿时据此认主人，生成解读时从它扣点数（匿名为 null 或不传）。 */
  ownerId?: string | null;
  /** 请求带来的删除凭证：没登录，或者结果不在这个账号名下时，凭它认起盘的人。 */
  deleteToken?: string | null;
}

export interface OrchestratorDeps {
  chart: ChartEngine;
  vision: VisionAdapter;
  lore: LoreMatcher;
  writer: ReadingWriter;
  safety: ContentSafety;
  store: ReadingStore;
  clock: Clock;
  log?: Logger;
  guard?: RequestGuard;
  budget?: BudgetBreaker;
  /** 点数；不传就不收。 */
  credits?: CreditGate;
  /** 结果保留天数，默认 180。 */
  retentionDays?: number;
  /** 同一条记录的解读锁多久后视为陈旧（进程崩溃或连接悬挂），默认 3 分钟。 */
  generationLockMs?: number;
  newId?: () => string;
  newToken?: () => string;
}

export interface OpenedReading {
  events: AsyncGenerator<StreamEvent>;
  /** 释放解读锁与准入名额；幂等。流自然结束、出错、被取消都会调用，路由在取消时也应调用。 */
  dispose(): void;
  /**
   * 最长开多久（毫秒），到点由路由按断开处理。比解读锁先到：不然连着不读的人能把锁和那笔扣点拖到「陈旧」，
   * 被当成崩溃留下的退掉。重放已写好的解读没有这个限制。
   */
  maxMs?: number;
}

const NO_FEATURES_MODEL = { provider: "none", name: "none", promptVersion: "-" } as const;
const MAGIC: { type: (typeof PHOTO_ACCEPTED_TYPES)[number]; test: (b: Uint8Array) => boolean }[] = [
  { type: "image/jpeg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: "image/png", test: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  {
    type: "image/webp",
    test: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50,
  },
];

export const sha256Hex = (s: string): string => createHash("sha256").update(s).digest("hex");

function zodMessage(error: { issues: { path: PropertyKey[]; message: string }[] }): string {
  const first = error.issues[0];
  const where = first && first.path.length > 0 ? `（${first.path.join(".")}）` : "";
  return `填写的内容不完整或格式不对${where}`;
}

export function createOrchestrator(deps: OrchestratorDeps) {
  const log = deps.log ?? nullLogger;
  const guard = deps.guard ?? openGuard;
  const budget = deps.budget ?? openBudget;
  const credits = deps.credits ?? openCredits;
  const retentionMs = (deps.retentionDays ?? 180) * 24 * 3600 * 1000;
  const lockMs = deps.generationLockMs ?? 3 * 60 * 1000;
  const newId = deps.newId ?? (() => nanoid(21));
  const newToken = deps.newToken ?? (() => nanoid(32));
  const locks = new Map<string, number>();

  const requireSpecies = (species: string) => {
    const pack = tryGetSpeciesPack(species);
    if (!pack) throw new ContractError("unknown_species", "没有这个物种");
    return pack;
  };

  const requireRecord = (species: string, id: string): StoredReading => {
    requireSpecies(species);
    const row = deps.store.get(species, id, deps.clock.now());
    if (!row) throw new ContractError("not_found", "找不到这条结果，可能已过期或被删除");
    return row;
  };

  /** 删除凭证对不对。比的是哈希，定长比较。 */
  const tokenMatches = (row: StoredReading, token: string | null | undefined): boolean => {
    if (!token) return false;
    const given = Buffer.from(sha256Hex(token), "hex");
    const stored = Buffer.from(row.deleteTokenHash, "hex");
    return given.length === stored.length && timingSafeEqual(given, stored);
  };

  /** 只让起盘的人动草稿：结果在这个账号名下，或者带着起盘时给的删除凭证（它本来就能删掉整份结果）。 */
  const requireOwner = (row: StoredReading, ctx: RequestContext): void => {
    if (row.ownerId && row.ownerId === ctx.ownerId) return;
    if (tokenMatches(row, ctx.deleteToken)) return;
    throw new ContractError("forbidden", "这份结果不是你起的盘，不能改");
  };

  const admit = (kind: AdmitKind, ctx: RequestContext) => {
    const a = guard.admit(kind, { client: ctx.client, account: ctx.ownerId });
    if (!a.ok) throw new RateLimitedError(a.retryAfterSec);
    return a;
  };

  const rejectedFeatures = (species: string, reason: PhotoReason): FeaturesJSON => ({
    schemaVersion: SCHEMA_VERSION,
    species,
    status: "rejected",
    quality: { isTarget: true, single: true, frontal: true, sharp: true, safe: true, reasons: [reason] },
    features: [],
    model: NO_FEATURES_MODEL,
  });

  async function matchLore(species: string, features: FeaturesJSON | null): Promise<LoreResult> {
    return await deps.lore.match(species, features);
  }

  const toRecord = (row: StoredReading): ReadingRecord => ({
    schemaVersion: SCHEMA_VERSION,
    species: row.species,
    id: row.id,
    status: row.status,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    input: row.input,
    chart: row.chart,
    features: row.features,
    lore: row.lore,
    reading: row.reading,
  });

  // ------------------------------------------------------------------ 流年流月按现在算

  /** 重算流年流月。算不出就保留起盘时的值，不让读取失败。 */
  async function currentChart(row: StoredReading): Promise<{ chart: ChartJSON; change: FlowChange }> {
    try {
      const flow = await deps.chart.computeFlow(row.chart, deps.clock);
      return { chart: { ...row.chart, flow }, change: flowChange(row.chart.flow, flow) };
    } catch (e) {
      log.error("flow.failed", { species: row.species, id: row.id, message: e instanceof Error ? e.message : String(e) });
      return { chart: row.chart, change: { year: false, month: false } };
    }
  }

  /** 存着的解读里，过期的两节换成按现在盘面生成的规则版（rulesOnly，不调模型、不占名额）。 */
  async function refreshReading(row: StoredReading, reading: ReadingJSON, chart: ChartJSON, change: FlowChange): Promise<ReadingJSON> {
    if (!hasChange(change)) return reading;
    const wctx = {
      species: row.species,
      input: row.input,
      chart,
      features: row.features,
      lore: row.lore ?? { schemaVersion: SCHEMA_VERSION, species: row.species, hits: [] },
      clock: deps.clock,
      rulesOnly: "budget" as const,
    };
    let fresh: ReadingJSON | null = null;
    try {
      for await (const ev of deps.writer.write(wctx)) if (ev.type === "reading") fresh = ev.data;
    } catch (e) {
      log.error("flow.writer_failed", { species: row.species, id: row.id, message: e instanceof Error ? e.message : String(e) });
    }
    return replaceFlowSections(reading, fresh ?? buildFallbackReading(wctx, { generatedBy: "rules", degradedReason: "budget" }), change);
  }

  /** 解读生成中（锁还没过期）。这时改面相、换照片会让写出来的解读和页面上的面相对不上。 */
  const generating = (id: string): boolean => {
    const held = locks.get(id);
    return held !== undefined && Date.now() - held < lockMs;
  };

  // ------------------------------------------------------------------ 1. 创建并排盘

  async function createReading(species: string, body: unknown, ctx: RequestContext): Promise<CreateReadingResponse> {
    requireSpecies(species);
    credits.requireEnough(ctx.ownerId ?? null); // 填好交上来时看一次够不够，页面据此弹提醒；传照片不再看
    const admission = admit("create", ctx);
    try {
      const parsed = petInputSchema.safeParse(body);
      if (!parsed.success) throw new ContractError("invalid_input", zodMessage(parsed.error));
      const input = parsed.data;
      if (input.species !== species) throw new ContractError("invalid_input", "物种与请求地址不一致");

      const now = deps.clock.now();
      const issues = checkPetInputAgainstClock(input, now);
      if (issues.length > 0) throw new ContractError("invalid_input", issues[0].message);

      const verdict = await deps.safety.checkText(input.name, species);
      if (!verdict.safe) {
        log.info("input.rejected", { species, reasons: verdict.reasons });
        throw new ContractError("invalid_input", "名字里有不能使用的内容，换一个试试");
      }

      let chart;
      try {
        chart = chartSchema.parse(await deps.chart.computeChart(input, deps.clock));
        if (chart.species !== species) throw new Error("盘面的物种与输入不一致");
      } catch (e) {
        log.error("chart.failed", { species, message: e instanceof Error ? e.message : String(e) });
        throw new ContractError("internal", "排盘出了点问题，请稍后再试");
      }

      const id = newId();
      const deleteToken = newToken();
      const expiresAt = new Date(now.getTime() + retentionMs).toISOString();
      deps.store.insert({
        id,
        species,
        status: "draft",
        createdAt: now.toISOString(),
        expiresAt,
        input: { name: input.name, sex: input.sex, mode: input.birth.mode },
        chart,
        features: null,
        lore: null,
        reading: null,
        deleteTokenHash: sha256Hex(deleteToken),
        ownerId: ctx.ownerId ?? null,
      });
      log.info("reading.created", { species, id, mode: input.birth.mode, owned: Boolean(ctx.ownerId) });
      return { id, deleteToken, expiresAt, chart };
    } finally {
      admission.release();
    }
  }

  // ------------------------------------------------------------------ 2. 照片

  async function uploadPhoto(
    species: string,
    id: string,
    upload: { bytes: Uint8Array; mimeType: string },
    ctx: RequestContext,
  ): Promise<FeaturesJSON> {
    const row = requireRecord(species, id);
    requireOwner(row, ctx);
    if (row.status !== "draft") throw new ContractError("conflict", "解读已经生成，不能再换照片");
    if (generating(id)) throw new ContractError("conflict", "解读正在生成，暂时不能换照片");
    if (upload.bytes.byteLength > MAX_PHOTO_BYTES) throw new ContractError("photo_too_large", "照片太大了，请压缩到 2 MB 以内再试");
    const magic = MAGIC.find((m) => m.test(upload.bytes));
    if (!magic || !(PHOTO_ACCEPTED_TYPES as readonly string[]).includes(upload.mimeType) || magic.type !== upload.mimeType) {
      throw new ContractError("photo_unreadable", "这张照片打不开，请换一张 JPG、PNG 或 WebP 图片");
    }

    const admission = admit("photo", ctx);
    try {
      const photo: PhotoInput = { bytes: upload.bytes, mimeType: upload.mimeType };
      let features: FeaturesJSON;
      if (budget.tripped(deps.clock.now())) {
        // 预算用尽：质检做不了，失败即关闭，用户仍可手选特征
        log.warn("photo.budget_tripped", { species });
        features = rejectedFeatures(species, "check_unavailable");
      } else {
        try {
          const raw = await deps.vision.analyze(species, photo, { signal: ctx.signal });
          const checked = featuresSchema.safeParse(raw);
          if (!checked.success || checked.data.species !== species) throw new Error("看图结果不符合契约");
          features = checked.data;
        } catch (e) {
          if (ctx.signal?.aborted) throw e;
          log.error("vision.failed", { species, message: e instanceof Error ? e.message : String(e) });
          features = rejectedFeatures(species, "check_unavailable");
        }
        features = await dropUnknownFeatures(species, features);
      }
      const lore = await matchLore(species, features);
      deps.store.setFeatures(id, features, lore);
      log.info("photo.analyzed", { species, id, status: features.status, count: features.features.length, reasons: features.quality?.reasons ?? [] });
      return features;
    } finally {
      admission.release();
    }
  }

  /** 看图适配器偶尔会给出词表外的取值：丢掉，状态降为 partial，避免前端拿到无法回显的选项。 */
  async function dropUnknownFeatures(species: string, features: FeaturesJSON): Promise<FeaturesJSON> {
    const kept: FeatureItem[] = [];
    for (const f of features.features) {
      if (await deps.lore.isKnownFeatureValue(species, f.feature, f.value)) kept.push(f);
    }
    if (kept.length === features.features.length) return features;
    log.warn("vision.unknown_values_dropped", { species, dropped: features.features.length - kept.length });
    return { ...features, features: kept, status: features.status === "ok" ? "partial" : features.status };
  }

  // ------------------------------------------------------------------ 3. 手改特征

  async function editFeatures(species: string, id: string, body: unknown, ctx: RequestContext): Promise<FeaturesEditResponse> {
    const row = requireRecord(species, id);
    requireOwner(row, ctx);
    if (row.status !== "draft") throw new ContractError("conflict", "解读已经生成，不能再改特征");
    if (generating(id)) throw new ContractError("conflict", "解读正在生成，暂时不能改特征");
    const parsed = featuresEditRequestSchema.safeParse(body);
    if (!parsed.success) throw new ContractError("invalid_input", zodMessage(parsed.error));
    admit("edit", ctx);

    const unknown: string[] = [];
    const seen = new Set<string>();
    const chosen: { feature: string; value: string }[] = [];
    for (const raw of parsed.data.features) {
      // 词表认取值时不管两头的空白，存的却必须是去掉空白的：否则同一个取值能写出无数种，每种在改正计数里占一行
      const f = { feature: raw.feature, value: raw.value.trim() };
      const key = `${f.feature}\u0000${f.value}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!(await deps.lore.isKnownFeatureValue(species, f.feature, f.value))) unknown.push(`${f.feature}=${f.value}`);
      chosen.push(f);
    }
    if (unknown.length > 0) {
      throw new ContractError("invalid_features", `这些特征不在可选范围内：${unknown.slice(0, 5).join("、")}`);
    }

    // 与模型识别结果一致的项保留原来的置信度与来源，其余算用户手选
    const previous = new Map((row.features?.features ?? []).map((f) => [`${f.feature}\u0000${f.value}`, f]));
    const items: FeatureItem[] = chosen.map((f) => {
      const old = previous.get(`${f.feature}\u0000${f.value}`);
      return old && old.source === "model" ? old : { feature: f.feature, value: f.value, confidence: 1, source: "user" };
    });
    // 清单与模型识别的完全一致（没增、没删、没改）才保留原状态，否则就是用户手选
    const unchanged =
      row.features !== null &&
      row.features.status !== "rejected" &&
      items.length > 0 &&
      items.length === row.features.features.length &&
      items.every((f) => f.source === "model");
    const features: FeaturesJSON = {
      schemaVersion: SCHEMA_VERSION,
      species,
      status: unchanged && row.features ? row.features.status : "manual",
      quality: row.features?.quality ?? null,
      features: items,
      model: row.features?.model ?? NO_FEATURES_MODEL,
    };
    const lore = await matchLore(species, features);
    deps.store.setFeatures(id, features, lore);
    const ran = row.features !== null && row.features.model.provider !== NO_FEATURES_MODEL.provider;
    deps.store.countFeatureEdits(species, modelCorrections(row.features?.features ?? [], chosen, ran));
    return { features, lore };
  }

  // ------------------------------------------------------------------ 4. 解读（NDJSON 事件流）

  function acquireLock(id: string): boolean {
    const now = Date.now();
    const held = locks.get(id);
    if (held !== undefined && now - held < lockMs) return false;
    locks.set(id, now);
    return true;
  }

  async function openReading(species: string, id: string, ctx: RequestContext): Promise<OpenedReading> {
    const row = requireRecord(species, id);
    const doneEvent: StreamEvent = { type: "done", data: { id, shareUrl: resultPath(species, id) } };

    // 已完成的记录直接重放，不调模型、不占名额。内容与取记录（GET）相同，凭编号就能看，不核对主人
    if (row.status === "ready" && row.reading) {
      const { chart, change } = await currentChart(row);
      const reading = await refreshReading(row, row.reading, chart, change);
      const replayRow = { ...row, reading };
      const events = (async function* (): AsyncGenerator<StreamEvent> {
        yield { type: "lore", data: replayRow.lore ?? { schemaVersion: SCHEMA_VERSION, species, hits: [] } };
        yield { type: "reading", data: replayRow.reading };
        yield doneEvent;
      })();
      return { events, dispose() {} };
    }

    requireOwner(row, ctx);
    if (!acquireLock(id)) throw new ContractError("conflict", "解读正在生成中，请稍候");
    let admission: ReturnType<typeof admit> | undefined;
    try {
      // 先问够不够再准入：点数不够的请求不占当天的次数；准入过了才真的扣
      credits.requireEnough(ctx.ownerId ?? null, id);
      admission = admit("reading", ctx);
      credits.charge(ctx.ownerId ?? null, id);
    } catch (e) {
      locks.delete(id);
      admission?.release();
      throw e;
    }
    let settled = false;
    /** AI 写的正文已经发出去过，而且没有降级：这时断开，和没看到就断开的不一样算。 */
    let sawText = false;
    /** 结这一次的账，只结一次。存完解读马上结；没走到那一步（出错、断开）由 dispose 结。 */
    const settle = (outcome: "delivered" | "failed" | "cut") => {
      if (settled) return;
      settled = true;
      try {
        if (outcome === "cut") credits.settleCut(id);
        else credits.settle(id, outcome === "delivered");
      } catch (e) {
        // 未完成的那条还在库里，定时清理会补上，不影响这次的响应
        log.error("credits.settle_failed", { id, outcome, message: e instanceof Error ? e.message : String(e) });
      }
    };
    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      settle(sawText ? "cut" : "failed");
      locks.delete(id);
      admission.release();
    };

    const events = (async function* (): AsyncGenerator<StreamEvent> {
      const started = Date.now();
      try {
        const lore = row.lore ?? (await matchLore(species, row.features));
        if (!row.lore) deps.store.setLore(id, lore);
        yield { type: "lore", data: lore };

        const now = deps.clock.now();
        const rulesOnly: DegradeReason | undefined = budget.tripped(now) ? "budget" : undefined;
        // 草稿可能是上个月起的盘：按现在的流年流月写，并存下来，以后判断是否过期以它为准
        const { chart, change } = await currentChart(row);
        if (hasChange(change)) deps.store.setChart(id, chart);
        const wctx = {
          species,
          input: row.input,
          chart,
          features: row.features,
          lore,
          clock: deps.clock,
          signal: ctx.signal,
          ...(rulesOnly ? { rulesOnly } : {}),
        };

        let degradedSeen = false;
        let reading: ReadingJSON | null = null;
        let failure: DegradeReason | null = null;
        try {
          for await (const ev of deps.writer.write(wctx)) {
            if (ctx.signal?.aborted) return;
            // reading 的细致校验在下面（失败记 critic）；这里只拦形状不对或不属于写作器的事件
            const shape = ev.type === "reading" ? { success: true } : streamEventSchema.safeParse(ev);
            if (!shape.success || !["delta", "reset", "degraded", "reading"].includes(ev.type)) {
              failure = "model_error";
              break;
            }
            if (ev.type === "degraded") {
              if (degradedSeen) continue;
              degradedSeen = true;
              sawText = false; // 降级了就给不出完整的 AI 解读，这时断开照样全退
              yield ev;
            } else if (ev.type === "reading") {
              const r = readingSchema.safeParse(ev.data);
              const problems = r.success ? checkReadingInvariants(r.data) : ["schema"];
              const ruleMismatch = r.success && (r.data.generatedBy === "rules") !== degradedSeen;
              if (!r.success || problems.length > 0 || ruleMismatch || r.data.species !== species) {
                log.warn("reading.invalid", { species, id, problems: problems.slice(0, 3), ruleMismatch });
                failure = "critic";
                break;
              }
              reading = r.data;
              break;
            } else {
              if (degradedSeen) continue; // degraded 之后不再收 delta、reset
              if (ev.type === "delta") sawText = true;
              yield ev;
            }
          }
        } catch (e) {
          if (ctx.signal?.aborted) return;
          log.error("writer.failed", { species, id, message: e instanceof Error ? e.message : String(e) });
          failure = isModelError(e) && e.code === "timeout" ? "timeout" : "model_error";
        }
        if (ctx.signal?.aborted) return;

        if (!reading) {
          failure ??= "model_error";
          sawText = false;
          if (!degradedSeen) {
            degradedSeen = true;
            yield { type: "degraded", data: { reason: failure, fallback: "rules" } };
          }
          reading = buildFallbackReading(wctx, { generatedBy: "rules", degradedReason: failure });
        }

        deps.store.complete(id, reading);
        settle(reading.generatedBy === "llm" ? "delivered" : "failed"); // 降级成规则版的退回；在发 reading 之前结，前端随后读到的余额就是对的
        log.info("reading.done", {
          species,
          id,
          ms: Date.now() - started,
          generatedBy: reading.generatedBy,
          degradedReason: reading.degradedReason,
          retried: reading.critic.retried,
        });
        yield { type: "reading", data: reading };
        yield doneEvent;
      } catch (e) {
        log.error("reading.failed", { species, id, message: e instanceof Error ? e.message : String(e) });
        settle("failed");
        yield { type: "error", data: { code: "internal", message: "服务出了点问题，请稍后再试" } };
      } finally {
        dispose();
      }
    })();

    return { events, dispose, maxMs: Math.floor(lockMs * 0.9) };
  }

  // ------------------------------------------------------------------ 5、6. 读取与删除

  function getRecord(species: string, id: string): ReadingRecord {
    return toRecord(requireRecord(species, id));
  }

  /** 结果页取记录用：流年流月与解读里对应的两节按现在的时间给。分享卡不展示它们，仍用 getRecord。 */
  async function currentRecord(species: string, id: string): Promise<ReadingRecord> {
    const row = requireRecord(species, id);
    const { chart, change } = await currentChart(row);
    const reading = row.reading ? await refreshReading(row, row.reading, chart, change) : null;
    return toRecord({ ...row, chart, reading });
  }

  function deleteReading(species: string, id: string, token: string | null): void {
    const row = requireRecord(species, id);
    if (!tokenMatches(row, token)) throw new ContractError("forbidden", "删除凭证不对");
    deps.store.delete(species, id);
    log.info("reading.deleted", { species, id });
  }

  // ------------------------------------------------------------------ 7. 账号名下的结果

  /** 「我的结果」列表上限：本机最多记 20 条，登录后名下可以多一些，列表给 100 条够用。 */
  const MAX_LISTED = 100;

  function listOwned(ownerId: string): ReadingSummary[] {
    return deps.store.listByOwner(ownerId, deps.clock.now(), MAX_LISTED);
  }

  /**
   * 把本机记着的匿名结果认领到账号名下：凭「结果编号加删除凭证」证明这条结果是你的。
   * 每一条各自出结果，一条失败不影响别的；重复认领、认领自己的都不报错。
   */
  function claimReadings(ownerId: string, items: ClaimItem[]): ClaimResultItem[] {
    const now = deps.clock.now();
    const results = items.map((item): ClaimResultItem => {
      // 物种不认识的按「找不到」处理，不抛错，免得一条坏数据让整批失败
      if (!tryGetSpeciesPack(item.species)) return { id: item.id, outcome: "gone" };
      return { id: item.id, outcome: deps.store.claim(item.species, item.id, sha256Hex(item.deleteToken), ownerId, now) };
    });
    const claimed = results.filter((r) => r.outcome === "claimed").length;
    if (claimed > 0) log.info("reading.claimed", { claimed, requested: items.length });
    return results;
  }

  /** 账号删除自己名下的结果：不需要删除凭证（换了设备也能删），但只能删自己的。 */
  function deleteOwned(ownerId: string, species: string, id: string): void {
    requireSpecies(species);
    if (!deps.store.deleteOwned(species, id, ownerId)) throw new ContractError("not_found", "找不到这条结果，可能已被删除");
    log.info("reading.deleted", { species, id, by: "owner" });
  }

  function purgeExpired(): number {
    return deps.store.purgeExpired(deps.clock.now());
  }

  return { createReading, uploadPhoto, editFeatures, openReading, getRecord, currentRecord, deleteReading, listOwned, claimReadings, deleteOwned, purgeExpired };
}

export type Orchestrator = ReturnType<typeof createOrchestrator>;
