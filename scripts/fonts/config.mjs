// 字体管线配置（T6-1）。
// 源字体：正文与标题宋体来自 @expo-google-fonts/noto-serif-sc（完整 TTF），楷体来自 @fontsource/lxgw-wenkai（整套字形的单个 woff2，
// 由 subset-font 解出后裁成 TTF；注意 @fontsource 的多数包和 lxgw-wenkai-webfont 是按区间切片的，不能当源）。都是 OFL-1.1。
// 输出：
//   lib/card/fonts/*.ttf          供 satori（服务端出图）使用，不支持 WOFF2
//   lib/card/fonts/*.glyphs.txt   输出字体实际覆盖的字符表（运行时用来过滤猫名）
//   public/fonts/kai.css、song.css、*.woff2  网页楷体与标题宋体，按 unicode-range 分片（见 web.mjs；OFL 文本一并放在同目录）

import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const TTF_DIR = path.join(ROOT, 'lib', 'card', 'fonts')
export const WEB_DIR = path.join(ROOT, 'public', 'fonts')
export const MANIFEST = path.join(TTF_DIR, 'manifest.json')

// 改动本数字会让 ensure 重新构建
export const PIPELINE_VERSION = 5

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
    // 认定书的大标题用宋体特粗；与正文同一个字体包、同一个族名，字重 900
    id: 'display',
    family: 'Noto Serif SC',
    pkg: '@expo-google-fonts/noto-serif-sc',
    file: '900Black/NotoSerifSC_900Black.ttf',
    licenseFile: 'LICENSE_FONT',
    charset: 'body',
    target: 'truetype',
    out: path.join(TTF_DIR, 'NotoSerifSC-Black.ttf'),
    glyphList: path.join(TTF_DIR, 'NotoSerifSC-Black.glyphs.txt'),
  },
  {
    // 标题、宠物名、干支：和网页标题同一个字重（见下面 WEB_SONG）
    id: 'title',
    family: 'Noto Serif SC SemiBold',
    pkg: '@expo-google-fonts/noto-serif-sc',
    file: '600SemiBold/NotoSerifSC_600SemiBold.ttf',
    licenseFile: 'LICENSE_FONT',
    charset: 'title',
    target: 'truetype',
    out: path.join(TTF_DIR, 'NotoSerifSC-SemiBold.ttf'),
    glyphList: path.join(TTF_DIR, 'NotoSerifSC-SemiBold.glyphs.txt'),
  },
  {
    // 楷体只写古籍引文，用字和正文同一套
    id: 'quote',
    family: 'LXGW WenKai',
    // 与网页楷体同一个简体版源（见下面 WEB_FONT）；它只有 woff2，subset-font 能读并输出 satori 要的 TTF
    pkg: '@fontsource/lxgw-wenkai',
    file: 'files/lxgw-wenkai-latin-500-normal.woff2',
    licenseFile: 'LICENSE',
    charset: 'body',
    target: 'truetype',
    out: path.join(TTF_DIR, 'LXGWWenKai-Regular.ttf'),
    glyphList: path.join(TTF_DIR, 'LXGWWenKai-Regular.glyphs.txt'),
  },
]

// 网页楷体：霞鹜文楷简体版切片输出（TC 版会把「黄」画成「黃」、标点居中，简体页面上不能用；
// 引文要逐字，字形也不能看着像改了字）。family 名要和 app/globals.css 的 --font-kai 一致
export const WEB_FONT = {
  id: 'kai',
  family: 'Maoxiang Kai',
  weight: '400',
  pkg: '@fontsource/lxgw-wenkai',
  // 这个包把 Regular 记作 500，文件名里的 latin 是包的叫法，实际是整套字形
  file: 'files/lxgw-wenkai-latin-500-normal.woff2',
  licenseFile: 'LICENSE',
  css: path.join(WEB_DIR, 'kai.css'),
  license: path.join(WEB_DIR, 'OFL-LXGWWenKai.txt'),
  restBlocks: 24,
}

// 网页标题宋体：思源宋体 SemiBold。Windows 没装思源宋体时，标题会落到老宋体（SimSun），笔画细、没有粗体，很难看。
// 只用一个字重，声明成 500 到 900，600 与 700 都用它，浏览器不再人工加粗
export const WEB_SONG = {
  id: 'song',
  family: 'Maoxiang Song',
  weight: '500 900',
  pkg: '@expo-google-fonts/noto-serif-sc',
  file: '600SemiBold/NotoSerifSC_600SemiBold.ttf',
  licenseFile: 'LICENSE_FONT',
  css: path.join(WEB_DIR, 'song.css'),
  license: path.join(WEB_DIR, 'OFL-NotoSerifSC.txt'),
  restBlocks: 24,
}

export const WEB_FONTS = [WEB_FONT, WEB_SONG]

// 字体支持不了、也不需要支持的字符：空白与不可见控制符
export function isIgnorableChar(ch) {
  const cp = ch.codePointAt(0)
  return cp <= 0x20 || (cp >= 0x7f && cp <= 0xa0) || cp === 0x200b || cp === 0x200c || cp === 0x200d || cp === 0xfeff || cp === 0x3000
}
