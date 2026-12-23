// 让抠出来的照片融进底图，不像贴纸：边缘向里羽化、下缘渐隐、边上透一点底色、色调压向绢本。
// 纯像素运算（RGBA 数组），浏览器和出样张的脚本共用；不用 canvas 的 filter（Safari 没有）。

export interface Pixels {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

export interface SoftenOptions {
  /** 羽化半径（像素，按出图尺寸） */
  feather?: number;
  /** 下缘渐隐：从第几行开始淡出、到第几行淡到最淡（按这张图自己的行号） */
  fade?: { from: number; to: number; floor: number };
}

/** 一维滑动平均，边界外按 0 算。 */
function blurLine(src: Float32Array, out: Float32Array, start: number, step: number, length: number, radius: number) {
  const span = radius * 2 + 1;
  let sum = 0;
  for (let i = 0; i <= radius && i < length; i++) sum += src[start + i * step];
  for (let i = 0; i < length; i++) {
    out[start + i * step] = sum / span;
    if (i + radius + 1 < length) sum += src[start + (i + radius + 1) * step];
    if (i - radius >= 0) sum -= src[start + (i - radius) * step];
  }
}

/** 三遍方框模糊，近似高斯。 */
export function blurPlane(plane: Float32Array, width: number, height: number, radius: number): Float32Array {
  const a = Float32Array.from(plane);
  const b = new Float32Array(plane.length);
  if (radius < 1) return a;
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < height; y++) blurLine(a, b, y * width, 1, width, radius);
    for (let x = 0; x < width; x++) blurLine(b, a, x, width, height, radius);
  }
  return a;
}

const smooth = (lo: number, hi: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/**
 * 就地处理 `pet`。`behind` 是它将要盖住的那块底图（同样大小），用来取边缘透进来的颜色。
 * 透明的地方仍然透明：羽化只往里收，不会把抠掉的背景带回来。
 */
export function softenPet(pet: Pixels, behind: Pixels, options: SoftenOptions = {}): void {
  const { width, height, data } = pet;
  if (behind.width !== width || behind.height !== height) throw new Error("底图要和照片一样大");
  const radius = Math.max(1, Math.round((options.feather ?? 9) / 2));
  const n = width * height;

  const alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) alpha[i] = data[i * 4 + 3];
  const near = blurPlane(alpha, width, height, radius);
  const wide = blurPlane(alpha, width, height, radius * 3);

  const channels = [0, 1, 2].map((c) => {
    const plane = new Float32Array(n);
    for (let i = 0; i < n; i++) plane[i] = behind.data[i * 4 + c];
    return blurPlane(plane, width, height, radius * 3);
  });
  // 绢本偏暖、反差低：照片往那边靠一点
  const tone = [
    [0.94, 12],
    [0.94, 10],
    [0.92, 10],
  ] as const;

  for (let i = 0; i < n; i++) {
    if (alpha[i] === 0) continue;
    // 越靠边越淡；细的胡须留两成，不至于整根没了
    const soft = 0.2 + 0.8 * smooth(96, 236, near[i]);
    let a = alpha[i] * soft;
    if (options.fade) {
      const y = Math.floor(i / width);
      a *= 1 - (1 - options.fade.floor) * smooth(options.fade.from, options.fade.to, y);
    }
    // 边上一圈透进底色（light wrap）
    const wrap = 0.45 * (1 - smooth(120, 255, wide[i]));
    for (let c = 0; c < 3; c++) {
      const toned = data[i * 4 + c] * tone[c][0] + tone[c][1];
      data[i * 4 + c] = Math.round(toned * (1 - wrap) + channels[c][i] * wrap);
    }
    data[i * 4 + 3] = Math.round(a);
  }
}
