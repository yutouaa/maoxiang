/**
 * 趣味人格测试的数据形状。题目、称号、文案全部来自 species/<id>/quiz.json，代码里不写任何一条。
 * 本文件与 score.ts 不依赖 zod，浏览器端可以直接引。
 */
export interface QuizAxis {
  key: string;
  label: string;
  /** 两个字母：选第一项记前一个，选第二项记后一个。 */
  letters: [string, string];
  /** 两端的中文名，画维度条用。 */
  poles: [string, string];
  /** 只有「对外喊得出口」的那一维带标签（如社交维度），结果页大字用。 */
  tags?: [string, string];
  /** 带标签那一维两端各自的插画（物种目录内的相对路径）。 */
  art?: [string, string];
}

export interface QuizQuestion {
  axis: string;
  text: string;
  options: [string, string];
}

export interface QuizType {
  title: string;
  comment: string;
}

export interface QuizCopy {
  title: string;
  intro: string;
  description: string;
  note: string;
  homeEntry: string;
  homeNote: string;
  nameLabel: string;
  namePlaceholder: string;
  fallbackName: string;
  start: string;
  previous: string;
  progress: string;
  resultHeadline: string;
  certificateBrand: string;
  certificateTitle: string;
  certificateLead: string;
  certificateSeal: string;
  witnessRight: string;
  witnessLeft: string;
  certificateNote: string;
  scan: string;
  serial: string;
  generating: string;
  failed: string;
  retry: string;
  save: string;
  share: string;
  retake: string;
  toChart: string;
  loginRequired: string;
  login: string;
  imageAlt: string;
  photoLabel: string;
  photoHint: string;
}

export interface Quiz {
  schemaVersion: 1;
  species: string;
  copy: QuizCopy;
  axes: QuizAxis[];
  questions: QuizQuestion[];
  types: Record<string, QuizType>;
}

/** 每题选了第几项。 */
export type QuizAnswer = 0 | 1;

export interface QuizAxisScore {
  axis: QuizAxis;
  /** 两端各得几题。 */
  counts: [number, number];
  letter: string;
}

export interface QuizResult {
  /** 四字母代号。 */
  code: string;
  title: string;
  comment: string;
  /** 带标签的那一维胜出的标签；没有带标签的维度时为 null。 */
  tag: string | null;
  /** 带标签的那一维胜出的是第几项；没有带标签的维度时为 0。配色与插画按它分。 */
  side: 0 | 1;
  axes: QuizAxisScore[];
}
