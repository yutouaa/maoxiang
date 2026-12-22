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

/** 挖空区域：窗口边框的内沿。照片垫在整个窗口外沿下面，金边盖住接缝。 */
export const PHOTO_HOLE = {
  x: PHOTO_WINDOW.x + PHOTO_WINDOW.border,
  y: PHOTO_WINDOW.y + PHOTO_WINDOW.border,
  width: PHOTO_WINDOW.width - PHOTO_WINDOW.border * 2,
  height: PHOTO_WINDOW.height - PHOTO_WINDOW.border * 2,
  radius: PHOTO_WINDOW.radius - PHOTO_WINDOW.border,
} as const

/** 版面分区（顶部坐标与高度）。overflow 检测按这些区域判断文字有没有溢出。 */
export const REGIONS = {
  /** 雅号的题款：照片窗口右侧的空白处，竖排。不在窗口里，放上照片也不会被盖住 */
  title: { left: 906, top: 262, width: 76, height: 520 },
  name: { left: 100, top: 872, width: 880, height: 108 },
  pillars: { left: 100, top: 992, width: 880, height: 144 },
  quote: { left: 100, top: 1166, width: 690, height: 186 },
  qr: { left: 834, top: 1166, width: 140, height: 140 },
  footer: { left: 100, top: 1356, width: 880, height: 28 },
} as const

export const QR_SIZE = 140
