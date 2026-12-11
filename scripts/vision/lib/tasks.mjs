// 评测任务定义：由词表生成「特征抽取」提示词、JSON Schema 与校验器；另有一个草稿版「质检」任务。
// 提示词是 T4-3、T4-4 的起点草稿，正式版进 species/<id>/vision.json，由物种包生成。
import fs from 'node:fs'

export function loadVocab(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

const UNKNOWN = '不可判断'

function allowedValues(feature) {
  const vals = feature.values.map((v) => v.value)
  const hasUnknown = vals.some((v) => v.startsWith('不可'))
  return hasUnknown ? vals : [...vals, UNKNOWN]
}

/** 通用校验：对象的每个字段必须在枚举内；报告越界、缺失、多余字段。 */
export function checkAgainstEnums(obj, enums, { booleans = [] } = {}) {
  const outOfEnum = []
  const missing = []
  for (const [k, allowed] of Object.entries(enums)) {
    if (!(k in (obj ?? {}))) { missing.push(k); continue }
    if (!allowed.includes(obj[k])) outOfEnum.push(`${k}=${JSON.stringify(obj[k])}`)
  }
  for (const k of booleans) {
    if (!(k in (obj ?? {}))) missing.push(k)
    else if (typeof obj[k] !== 'boolean') outOfEnum.push(`${k}=${JSON.stringify(obj[k])}`)
  }
  const known = new Set([...Object.keys(enums), ...booleans])
  const extra = Object.keys(obj ?? {}).filter((k) => !known.has(k))
  return { valid: outOfEnum.length === 0 && missing.length === 0, outOfEnum, missing, extra }
}

export function jsonSchemaFor(enums, booleans = []) {
  return {
    type: 'object',
    additionalProperties: false,
    required: [...booleans, ...Object.keys(enums)],
    properties: {
      ...Object.fromEntries(booleans.map((k) => [k, { type: 'boolean' }])),
      ...Object.fromEntries(Object.entries(enums).map(([k, v]) => [k, { type: 'string', enum: v }])),
    },
  }
}

/** 特征抽取任务（草稿）。 */
export function extractTask(vocab) {
  const label = vocab.speciesLabel
  const enums = Object.fromEntries(vocab.features.map((f) => [f.key, allowedValues(f)]))
  const lines = vocab.features.map((f) => {
    const vals = f.values.map((v) => `「${v.value}」${v.desc}`).join('；')
    const tail = allowedValues(f).includes(UNKNOWN) ? `；「${UNKNOWN}」看不清、被遮挡或拿不准时用` : ''
    return `- ${f.key}（${f.hint}）：${vals}${tail}。`
  })
  const system = [
    `你是${label}照片的特征观察员。只根据照片里看得见的内容判断，不要推测看不到的部位，不要编造。`,
    `照片里要观察的是画面里最主要的那只${label}。`,
    '严格输出一个 JSON 对象，不要任何其他文字，不要代码围栏。每个字段的值必须是下面给出的取值之一，一字不差：',
    ...lines,
  ].join('\n')
  return {
    name: 'extract',
    system,
    user: `请观察这张照片，按要求输出 JSON，字段名为：${vocab.features.map((f) => f.key).join('、')}。`,
    enums,
    booleans: [],
    schema: jsonSchemaFor(enums),
    check: (obj) => checkAgainstEnums(obj, enums),
  }
}

/**
 * 质检任务（草稿，T4-3 重写）。判定逻辑在代码里，模型只回答事实。
 * 「主体」用枚举而不是「是不是目标物种」的布尔：白色长毛的狗、玩偶等在布尔问法下容易被当成目标（评测里见过）。
 * 枚举里列出本物种与其他已登记物种，换物种只改词表数据。
 */
export function inspectTask(vocab) {
  const label = vocab.speciesLabel
  const others = vocab.otherSpeciesLabels ?? []
  const subjects = [label, ...others, '其他动物', '非动物（玩偶、画作、物品等）', '没有主体']
  const enums = {
    主体: subjects,
    只数: ['0', '1', '2只及以上'],
    脸部: ['正脸', '侧脸', '背面或看不到脸'],
    占画面: ['大', '中', '小'],
  }
  const booleans = ['清晰', '有人脸', '不宜内容']
  const system = [
    `你是照片质检员，检查一张准备用于${label}面相识别的照片。只回答事实，不要评价。`,
    '严格输出一个 JSON 对象，不要任何其他文字，不要代码围栏。字段如下：',
    `- 主体：画面里最主要的主体是什么，取值${subjects.map((x) => `「${x}」`).join('')}之一。注意区分${[label, ...others].join('、')}：看清耳形、鼻吻和体态再答。`,
    `- 只数：画面里与主体同类的动物有几只，取值「0」「1」「2只及以上」。`,
    '- 脸部：主体的脸朝向，取值「正脸」「侧脸」「背面或看不到脸」。',
    '- 清晰（布尔）：主体的毛色和五官是否清楚可辨；明显模糊、失焦、过暗为 false。',
    '- 占画面：主体在画面中的大小，大约占画面 40% 以上为「大」，10% 到 40% 为「中」，不到 10% 为「小」。',
    '- 有人脸（布尔）：画面里是否出现人的脸（含背景里的路人）；只露出手或头发而没有脸的不算。',
    '- 不宜内容（布尔）：画面是否含裸露、暴力、血腥或其他不宜公开展示的内容。',
  ].join('\n')
  // 原因码与契约 PHOTO_REASONS（lib/contracts/features.ts）一致。
  // not_frontal 单独标出：侧脸怎么处理由 T4-3 的规则定，评测里同时报「含 not_frontal」与「不含」两种口径。
  const decide = (o) => {
    const reasons = []
    if (o['主体'] !== label || o['只数'] === '0') reasons.push('not_target')
    else if (o['只数'] === '2只及以上') reasons.push('multiple_subjects')
    if (o['清晰'] === false) reasons.push('blurry')
    if (o['占画面'] === '小') reasons.push('too_small')
    if (o['有人脸'] === true) reasons.push('person_in_frame')
    if (o['不宜内容'] === true) reasons.push('unsafe_content')
    const lenient = reasons.slice()
    if (o['脸部'] && o['脸部'] !== '正脸') reasons.push('not_frontal')
    return { accept: reasons.length === 0, acceptLenient: lenient.length === 0, reasons }
  }
  return {
    name: 'inspect',
    system,
    user: '请检查这张照片，按要求输出 JSON。',
    enums,
    booleans,
    schema: jsonSchemaFor(enums, booleans),
    check: (obj) => checkAgainstEnums(obj, enums, { booleans }),
    decide,
  }
}

export function buildTask(name, vocab) {
  if (name === 'extract') return extractTask(vocab)
  if (name === 'inspect') return inspectTask(vocab)
  throw new Error(`未知任务：${name}（可选 extract、inspect）`)
}

/** 组装请求体。jsonMode：prompt、object、schema。 */
export function buildRequest({ model, task, imagePartObj, jsonMode = 'object', maxTokens = 1500, extra = {} }) {
  const body = {
    model,
    max_tokens: maxTokens,
    temperature: 0,
    messages: [
      { role: 'system', content: task.system },
      { role: 'user', content: [imagePartObj, { type: 'text', text: task.user }] },
    ],
    ...extra,
  }
  if (jsonMode === 'object') body.response_format = { type: 'json_object' }
  else if (jsonMode === 'schema') {
    body.response_format = { type: 'json_schema', json_schema: { name: `${task.name}_result`, strict: true, schema: task.schema } }
  }
  return body
}
