import { z } from "zod";
import { DEGRADE_REASONS, PHOTO_REASONS, SECTION_KEYS } from "@/lib/contracts";
import { DEFAULT_SHARE_LABELS, type ShareLabels } from "../share/labels";

/**
 * species/<id>/copy.json 的结构。页面文案只从这里取，页面代码里不写物种字面量。
 * 带 {name} 形式的占位符由 fill() 替换。随任务推进只增不删字段（T2-3、T2-4 会补 result、info）。
 */
const text = z.string().min(1);

const mode = z.object({ label: text, hint: text });

/** 按契约里的枚举生成「每个取值都必须有文案」的对象：契约加了新取值而文案没跟上时，校验会报错 */
function mapOf<K extends string>(keys: readonly K[]) {
  return z.object(Object.fromEntries(keys.map((k) => [k, text])) as Record<K, typeof text>);
}

const infoSection = z.object({ heading: text, paragraphs: z.array(text).min(1) });
const infoPage = z.object({ title: text, lead: text });

/** 免责声明与隐私说明的章节顺序；验收要求至少含「仅供娱乐、照片不保存、数据发往模型」三类声明 */
export const LEGAL_SECTION_KEYS = ["entertainment", "photo", "model", "retention", "local", "external"] as const;

function mapOfSections<K extends string>(keys: readonly K[]) {
  return z.object(Object.fromEntries(keys.map((k) => [k, infoSection])) as Record<K, typeof infoSection>);
}

/** 分享面板的文案（T6 的 ShareLabels 每一项都要有） */
const shareLabels = mapOf(Object.keys(DEFAULT_SHARE_LABELS) as Array<keyof ShareLabels>);

export const copySchema = z.object({
  schemaVersion: z.literal(1),
  species: text,
  /** 物种称呼，如页头小字 */
  name: text,
  home: z.object({ enter: text, desc: text, sources: z.array(text).min(1) }),
  /** 画里换成自家那只时的说明：处理中、换好了、没抠成（只有圆窗里放照片）、换回按钮、换回之后 */
  pet: z.object({ swapping: text, done: text, photoOnly: text, restore: text, restored: text }),
  input: z.object({
    title: text,
    intro: text,
    /** 输入页的 meta 描述（搜索结果与分享预览里的那一句）：写这一页能做什么，不是页面上的导语 */
    description: text,
    steps: z.array(z.object({ n: text, title: text, body: text })).length(3),
    name: z.object({ label: text, placeholder: text, hint: text }),
    sex: z.object({
      label: text,
      options: z.object({ male: text, female: text, unknown: text }),
    }),
    birth: z.object({
      label: text,
      modes: z.object({ exact: mode, year_month: mode, adoption: mode }),
      birthDate: text,
      birthYearMonth: text,
      homeDate: text,
      year: text,
      month: text,
      day: text,
      pickYear: text,
      pickMonth: text,
      pickDay: text,
    }),
    noHour: z.object({ summary: text, body: text }),
    photo: z.object({
      label: text,
      hint: text,
      choose: text,
      capture: text,
      remove: text,
      processing: text,
      ready: text,
      previewAlt: text,
      sizeNote: text,
    }),
    photoErrors: z.object({
      not_image: text,
      unsupported: text,
      too_large: text,
      decode_failed: text,
      encode_failed: text,
    }),
    errors: z.object({
      name_empty: text,
      name_too_long: text,
      birth_missing: text,
      birth_year_month_missing: text,
      birth_invalid: text,
      birth_future: text,
      birth_too_old: text,
      home_missing: text,
      home_invalid: text,
      home_future: text,
      home_before_birth: text,
      home_too_old: text,
    }),
    submit: text,
    submitting: text,
    submitFailed: text,
    formErrorsSummary: text,
  }),
  lore: z.object({
    title: text,
    intro: text,
    count: text,
    groupCount: text,
    empty: text,
    back: text,
    detailBack: text,
    fields: z.object({ book: text, juan: text, men: text, layer: text, marker: text, cited: text, features: text, quote: text, related: text }),
  }),
  info: z.object({
    back: text,
    /** description 是页面的 meta 描述：写这一页讲了什么，不是 lead 的复述 */
    about: infoPage.extend({ description: text, sections: z.array(infoSection).min(1) }),
    /** description 是页面的 meta 描述（60 到 90 字，概括三类声明；lead 太短，不能直接当描述） */
    legal: infoPage.extend({ description: text, sections: mapOfSections(LEGAL_SECTION_KEYS) }),
  }),
  result: z.object({
    title: text,
    /** 结果页的分享预览（OG 标题与描述）：服务端取不到猫名，也不该带，写通用的 */
    meta: z.object({ title: text, description: text }),
    share: shareLabels,
    loading: text,
    /** 盘面取回后的读屏播报句（与 loading 成对） */
    ready: text,
    notFound: z.object({ title: text, body: text, back: text }),
    loadFailedTitle: text,
    /** 访客（点开别人分享链接的人）看到的话：不能改面相、不能生成解读、不能删 */
    visitor: z.object({ note: text, cta: text, noReading: text, locked: text }),
    loadFailed: text,
    retry: text,
    chart: z.object({
      title: text,
      pillarNames: z.object({ year: text, month: text, day: text, hour: text }),
      hourNone: text,
      hourWhy: text,
      rows: z.object({ element: text, tenGod: text, nayin: text }),
      /** 盘面下方可展开的术语说明：十神、纳音各一句，行标签取自 rows */
      glossary: z.object({ summary: text, tenGod: text, nayin: text }),
      dayIsSelf: text,
      source: z.object({ birth: text, adoption: text, substitute: text }),
      confidence: z.object({ high: text, medium: text, low: text }),
      dayMaster: z.object({ label: text, season: text, yin: text, yang: text, summary: text }),
      elements: z.object({ title: text, names: z.object({ 木: text, 火: text, 土: text, 金: text, 水: text }), aria: text }),
      notes: text,
      /**
       * 盘面下方的说明只留引擎没说的：到家日盘与只知年月，引擎的 warnings 与各柱的 note 已经把「按什么起算、交节前后各是什么柱」说全了
       * （docs/chart-rules.md），再写一遍就重复。所以只有「按出生日期起盘」这一句是面板自己的。
       */
      mode: z.object({ exact: text }),
    }),
    flow: z.object({
      title: text,
      year: text,
      month: text,
      range: text,
      tenGodLabel: text,
      relationText: text,
      relationTypes: z.object({ 冲: text, 合: text, 刑: text, 害: text, 破: text }),
      pillarWith: z.object({ year: text, month: text, day: text }),
      none: text,
      note: text,
    }),
    features: z.object({
      title: text,
      intro: text,
      /** 解读在写或已写好时代替 intro：面相已锁定 */
      locked: text,
      recognizing: text,
      status: z.object({ ok: text, partial: text, manual: text, rejected: text }),
      noPhoto: text,
      uploadFailed: text,
      chip: z.object({ model: text, user: text, lowConfidence: text }),
      edit: text,
      editTitle: text,
      /** 补选（这一项原先没有值）时表单的标题，与 editTitle（改已有的一项）区分 */
      addTitle: text,
      pickOne: text,
      clear: text,
      other: text,
      save: text,
      saving: text,
      cancel: text,
      add: text,
      addPick: text,
      /** 选好要补的那一项之后，打开改选表单的按钮（与入口的 add 区分） */
      addConfirm: text,
      saveFailed: text,
      empty: text,
      loreCount: text,
      reasons: mapOf(PHOTO_REASONS),
      reasonFallback: text,
      photoReplace: text,
      photoUpload: text,
    }),
    reading: z.object({
      title: text,
      generate: text,
      generating: text,
      hint: text,
      waitFeatures: text,
      /** 窄屏吸底的「生成解读」条：现在按哪些面相写 */
      bar: z.object({ features: text, none: text, recognizing: text, review: text, pick: text }),
      /** 面相一节下面折叠列出的其余命中条文（只列原文，不写评语） */
      more: z.object({ summary: text, full: text, partial: text }),
      sections: mapOf(SECTION_KEYS),
      basis: z.object({ classic: text, derived: text }),
      basisHint: z.object({ classic: text, derived: text }),
      cite: z.object({ show: text, summary: text, quote: text, source: text, entry: text }),
      badge: z.object({ rules: text, llm: text }),
      degraded: z.object({ ...mapOf(DEGRADE_REASONS).shape, default: text }),
      streaming: text,
      failed: text,
      done: text,
    }),
    actions: z.object({
      share: text,
      again: text,
      delete: text,
      deleteConfirm: text,
      deleteYes: text,
      deleteNo: text,
      deleting: text,
      deleteFailed: text,
      noToken: text,
    }),
  }),
});

export type SpeciesCopy = z.infer<typeof copySchema>;
