// 分享卡几何常量。服务端出图（template.ts）与浏览器端合成（compose.ts）共用，
// 所以这个文件不能依赖任何 Node 专属模块。

export const CARD_WIDTH = 1080
export const CARD_HEIGHT = 1440
export const OG_WIDTH = 1200
export const OG_HEIGHT = 630

/** 照片窗口：金边矩形，四角略圆。窗口内部在模板里画的是剪影，浏览器合成时会把这块挖空、在下面垫照片。 */
export const PHOTO_WINDOW = {
  x: 220,
  y: 240,
  width: 640,
  height: 600,
  border: 5,
  radius: 12,
} as const

/**
 * 认定书（趣味测试结果卡）上放猫的地方。服务端只出花卷、文字和底板，猫在浏览器里贴上去（compose.ts）。
 * 抠好的猫站在花卷前，身子沉到下半的底板后面；用户的照片抠不干净时放进金线圆窗。
 */
export const CERT_SCENE = {
  /** 底板上沿。与 scripts/art/card.mjs 拼底图的分界一致 */
  panelTop: 980,
  pet: { top: 292, sink: 70, maxWidth: 960 },
  window: { cx: 540, cy: 658, outer: 348, inner: 320 },
  /** 压在底板上沿的方印。浏览器贴完猫要把它原样盖回去 */
  stamp: { cx: 948, cy: 972, size: 152, angle: -6 },
} as const

/** 抠好的猫摆在哪里：尽量撑满，头顶不压过标题，身子一定伸到底板下面。 */
export function placePet(width: number, height: number): { x: number; y: number; width: number; height: number } {
  const { top, sink, maxWidth } = CERT_SCENE.pet
  const scale = Math.min((CERT_SCENE.panelTop + sink - top) / height, maxWidth / width)
  const y = Math.max(top, CERT_SCENE.panelTop + 34 - height * scale)
  return { x: Math.round((CARD_WIDTH - width * scale) / 2), y: Math.round(y), width: Math.round(width * scale), height: Math.round(height * scale) }
}

/**
 * 贴上去的照片融进花卷的力度（认定书与合盘图共用）：边缘羽化、身后一团浅光、
 * 下缘只在贴着底板的一小截里淡一点，身子要看得全。
 */
export const SOFT = { feather: 11, fadeRise: 40, fadeFloor: 0.76, mistRise: 52, mistAlpha: 0.16, glow: 0.5 } as const

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** 合盘图与座次图上照片的位置。底图的分界见 scripts/art/card.mjs，圆像的金圈见 lib/card/hepan.ts */
export const HEPAN_SCENE = {
  pair: {
    panelTop: 980,
    sink: 70,
    slots: [
      { cx: 318, height: 640, maxWidth: 620 },
      { cx: 772, height: 660, maxWidth: 560 },
    ],
    stamp: { cx: 540, cy: 972, size: 152, angle: -6 },
  },
  seats: {
    panelTop: 800,
    sink: 56,
    slot: { cx: 540, height: 540, maxWidth: 700 },
    stamp: { cx: 890, cy: 794, size: 152, angle: -6 },
    avatar: { top: 1014, size: 196, inner: 180, left: 81, width: 918 },
  },
} as const

/** 抠好的那只摆进一个位子：底边沉到底板下面，左右不出画。 */
export function placeInSlot(width: number, height: number, slot: { cx: number; height: number; maxWidth: number }, bottom: number): Box {
  const scale = Math.min(slot.height / height, slot.maxWidth / width)
  const w = Math.round(width * scale)
  const h = Math.round(height * scale)
  return { x: Math.min(Math.max(Math.round(slot.cx - w / 2), 0), CARD_WIDTH - w), y: bottom - h, width: w, height: h }
}

/** 座次图上当家以外几位圆像的圆心。 */
export function avatarCenters(count: number): { cx: number; cy: number }[] {
  const { left, width, top, size } = HEPAN_SCENE.seats.avatar
  return Array.from({ length: count }, (_, i) => ({ cx: left + (width * (i + 0.5)) / count, cy: top + size / 2 }))
}

/** 版面分区（顶部坐标与高度）。overflow 检测按这些区域判断文字有没有溢出。 */
export const REGIONS = {
  /** 雅号的题款：照片窗口右侧的空白处，竖排。不在窗口里，放上照片也不会被盖住 */
  title: { left: 906, top: 262, width: 76, height: 520 },
  name: { left: 100, top: 892, width: 880, height: 104 },
  pillars: { left: 100, top: 1006, width: 880, height: 144 },
  quote: { left: 100, top: 1176, width: 690, height: 176 },
  qr: { left: 834, top: 1174, width: 140, height: 140 },
  footer: { left: 100, top: 1356, width: 880, height: 28 },
} as const

export const QR_SIZE = 140
