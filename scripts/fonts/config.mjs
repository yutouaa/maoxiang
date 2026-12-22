// 字体管线配置（T6-1）。
// 源字体来自 npm 包 @expo-google-fonts/*（含完整 TTF，OFL-1.1）。
// 注意：@fontsource/* 与 lxgw-wenkai-webfont 只带 woff2 切片，satori 读不了，不能当源。
// 输出：
//   lib/card/fonts/*.ttf          供 satori（服务端出图）使用，不支持 WOFF2
//   lib/card/fonts/*.glyphs.txt   输出字体实际覆盖的字符表（运行时用来过滤猫名）
//   public/fonts/kai.css、*.woff2  网页楷体，按 unicode-range 分片（见 web.mjs；OFL 文本一并放在同目录）

import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const TTF_DIR = path.join(ROOT, 'lib', 'card', 'fonts')
export const WEB_DIR = path.join(ROOT, 'public', 'fonts')
export const MANIFEST = path.join(TTF_DIR, 'manifest.json')

// 改动本数字会让 ensure 重新构建
export const PIPELINE_VERSION = 2

// charset 取值：
//   body  = ASCII + 常用标点 + GB2312 一级字（3755）+ 项目用字
//   title = body + GB2312 二级字（3008），标题与猫名用，猫名常用字如「橘、咪、喵」在二级字里
export const FONT_JOBS = [
  {
    id: 'body',
    family: 'Noto Serif SC',
    pkg: '@expo-google-fonts/noto-serif-sc',
    file: '400Regular/NotoSerifSC_400Regular.ttf',
    licenseFile: 'LICENSE_FONT',
    charset: 'body',
    target: 'truetype',
    out: path.join(TTF_DIR, 'NotoSerifSC-Regular.ttf'),
    glyphList: path.join(TTF_DIR, 'NotoSerifSC-Regular.glyphs.txt'),
  },
  {
    id: 'title',
    family: 'LXGW WenKai TC',
    pkg: '@expo-google-fonts/lxgw-wenkai-tc',
    file: '400Regular/LXGWWenKaiTC_400Regular.ttf',
    licenseFile: 'LICENSE_FONT',
    charset: 'title',
    target: 'truetype',
    out: path.join(TTF_DIR, 'LXGWWenKaiTC-Regular.ttf'),
    glyphList: path.join(TTF_DIR, 'LXGWWenKaiTC-Regular.glyphs.txt'),
  },
]

// 网页楷体：霞鹜文楷简体版切片输出（TC 版会把「黄」画成「黃」、标点居中，简体页面上不能用；
// 引文要逐字，字形也不能看着像改了字）。family 名要和 app/globals.css 的 --font-kai 一致
export const WEB_FONT = {
  family: 'Maoxiang Kai',
  pkg: '@fontsource/lxgw-wenkai',
  // 这个包把 Regular 记作 500，文件名里的 latin 是包的叫法，实际是整套字形
  file: 'files/lxgw-wenkai-latin-500-normal.woff2',
  licenseFile: 'LICENSE',
  css: path.join(WEB_DIR, 'kai.css'),
  license: path.join(WEB_DIR, 'OFL-LXGWWenKai.txt'),
  restBlocks: 24,
}

// 字体支持不了、也不需要支持的字符：空白与不可见控制符
export function isIgnorableChar(ch) {
  const cp = ch.codePointAt(0)
  return cp <= 0x20 || (cp >= 0x7f && cp <= 0xa0) || cp === 0x200b || cp === 0x200c || cp === 0x200d || cp === 0xfeff || cp === 0x3000
}
