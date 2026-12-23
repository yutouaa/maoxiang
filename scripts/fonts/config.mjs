// 字体管线配置（T6-1）。
// 源字体：分享卡的宋体来自 @expo-google-fonts/noto-serif-sc（完整 TTF），网页标题的朱雀仿宋来自 @fontpkg/zhuque-fangsong-technical-preview（完整 TTF），
// 楷体来自 @fontsource/lxgw-wenkai（整套字形的单个 woff2，由 subset-font 解出后裁成 TTF；注意 @fontsource 的多数包和 lxgw-wenkai-webfont 是按区间切片的，不能当源）。都是 OFL-1.1。
// 输出：
//   lib/card/fonts/*.ttf          供 satori（服务端出图）使用，不支持 WOFF2
//   lib/card/fonts/*.glyphs.txt   输出字体实际覆盖的字符表（运行时用来过滤猫名）
//   public/fonts/kai.css、song.css、*.woff2  网页楷体与标题仿宋，按 unicode-range 分片（见 web.mjs；OFL 文本一并放在同目录）

import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const TTF_DIR = path.join(ROOT, 'lib', 'card', 'fonts')
export const WEB_DIR = path.join(ROOT, 'public', 'fonts')
export const MANIFEST = path.join(TTF_DIR, 'manifest.json')

// 改动本数字会让 ensure 重新构建。web.mjs 的代码与规则（取字规则、分片方式）不进输入指纹，改了它们要同时改这个数字
export const PIPELINE_VERSION = 8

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
    // 与网页楷体同一个简体版源（见下面 WEB_FACES 里的 kai）；它只有 woff2，subset-font 能读并输出 satori 要的 TTF
    pkg: '@fontsource/lxgw-wenkai',
    file: 'files/lxgw-wenkai-latin-500-normal.woff2',
    licenseFile: 'LICENSE',
    charset: 'body',
    target: 'truetype',
    out: path.join(TTF_DIR, 'LXGWWenKai-Regular.ttf'),
    glyphList: path.join(TTF_DIR, 'LXGWWenKai-Regular.glyphs.txt'),
  },
]

// 网页字体面（见 docs/card-fonts.md「网页字体」）。每一项是一组 @font-face：族名、字重、字体源、常用字集、rest 片数。
// 同一个 family 可以有多个字重：各占一项、id 不同、css 写同一个文件，各自有自己的常用字集与 rest 兜底（每个字重要自己覆盖全部字）。
// 加一个面（比如楷体再来一个 500）只需要在 WEB_FACES 里添一项，不用改 web.mjs、build.mjs、ensure.mjs。
//   id            文件名前缀：<id>-<片名>.<哈希>.woff2，全局唯一
//   family        CSS 的 font-family，要和 app/theme.css 的 --font-* 一致
//   weight        @font-face 的 font-weight（单值或区间）
//   pkg、file、licenseFile  字体源：devDependencies 里的包与包内文件、许可文件（包里没附许可文本的，写仓库里那份的绝对路径）
//   css、license  输出的声明文件与 OFL 文本；css 路径相同的几项写进同一个文件
//   sets          常用字集，按声明顺序（CSS 里后声明的优先）。{ name: 片名, source: 来源 }；
//                 来源是 web.mjs 里 CHAR_SOURCES 的名字（title-common、lore），或 (ctx) => Iterable<string> 的函数（ctx.root 是仓库根）。
//                 同一个字出现在几个集里，只留在声明靠后的那个集
//   restBlocks    不在任何常用字集里的字，按码位平均切成这么多片兜底（猫名这类用户输入落到哪片下哪片）；0 是不要兜底
//   spaceIn       可选，把空格放进哪一片。浏览器按「第一个区间里含空格的字体」定行高和基线：不放，基线就由后面的系统字体定，
//                 各台设备的系统字体不同，标签、按钮里的字会忽高忽低。写正文的面要放
//   metrics       可选，写进 @font-face 的上下高度（ascent-override、descent-override）。Safari 不认，会按字体原来的高度排
//   keepFeatures  可选。子集保留的排版特性，缺省用 WEB_KEEP_FEATURES

// 子集保留的 OpenType 排版特性。默认保留全部会把 aalt、fwid、hwid、pwid 等备用字形的闭包一起带进来（title 片多出约 30 KB），
// 而站内没有用到它们。vert、vrt2 管竖排（首页与古籍词条页的竖排文字），halt、vhal、chws、vchw 管标点挤压，别删。
// 要用 font-variant-east-asian 或 font-feature-settings 之前，先把对应特性加到这里（tests/card/fonts.test.ts 有守卫）。
export const WEB_KEEP_FEATURES = ['kern', 'ccmp', 'locl', 'liga', 'clig', 'calt', 'rlig', 'rclt', 'mark', 'mkmk', 'vert', 'vrt2', 'vkrn', 'halt', 'vhal', 'chws', 'vchw']

// 标题字（仿宋）的常用字集：lore 是古籍引文与雅号用字，其余三片是界面短句、标题、干支，按页面分：
// 首页与起盘页只要 title；账号、关于、测验这几页再加 shared；结果页三片都要。仿宋的笔画边缘细节多，每个字比思源宋体大七成，合成一片有 200 KB
const TITLE_SETS = [
  { name: 'lore', source: 'lore' },
  { name: 'result', source: 'title-result' },
  { name: 'shared', source: 'title-shared' },
  { name: 'title', source: 'title-common' },
]
// 楷体是全站正文，按「哪些页面用到」分片（取字规则见 page-chars.mjs）：每个页面都要 common，多数页面再加 shared 和自己那一片
const BODY_SETS = [
  { name: 'lore', source: 'page-lore' },
  { name: 'reading', source: 'page-reading' },
  { name: 'info', source: 'page-info' },
  { name: 'quiz', source: 'page-quiz' },
  { name: 'result', source: 'page-result' },
  { name: 'shared', source: 'page-shared' },
  { name: 'common', source: 'page-common' },
]

export const WEB_FACES = [
  // 霞鹜文楷简体版切片输出（TC 版会把「黄」画成「黃」、标点居中，简体页面上不能用；引文要逐字，字形也不能看着像改了字）。
  // 文件名里的 latin 是包的叫法，实际是整套字形。正文用常规字重（包里记作 500）：加粗的那一份在一倍屏上
  // 笔锋糊掉，每一笔都成了一样粗的直杠，用户说「感觉很硬」。只用这一个字重，声明成 400 到 900，强调的字不再由浏览器人工加粗。猫名这类用户输入落在 rest，切成 96 片，每个生僻字只拉一小片
  {
    id: 'kai',
    family: 'Maoxiang Kai',
    weight: '400 900',
    pkg: '@fontsource/lxgw-wenkai',
    file: 'files/lxgw-wenkai-latin-500-normal.woff2',
    licenseFile: 'LICENSE',
    css: path.join(WEB_DIR, 'kai.css'),
    license: path.join(WEB_DIR, 'OFL-LXGWWenKai.txt'),
    sets: BODY_SETS,
    spaceIn: 'common',
    // 霞鹜文楷的字在行里偏上，标签和按钮里看着不居中。总高不变，把字整体放低约 0.05em
    metrics: 'ascent-override:98%;descent-override:20.4%',
    restBlocks: 96,
  },
  // 网页标题：朱雀仿宋。以民国铅字仿宋为底本，横画带斜势、收笔圆软，和楷体正文像同一只手写的；原先的思源宋体 SemiBold 横平竖直，看着硬。
  // id 与 css 文件名沿用 song（仿宋也是宋体的一支，网址、样式类名 font-song 与测试都认它）。它只有一个字重，声明成 400 到 900，浏览器不人工加粗。
  // 包里是上游的整套 TTF，没有附许可文本，用仓库里存的那份。字库约 1.29 万字，GB2312 全有；古籍里个别没有的字由楷体补（见 app/theme.css）。
  // 猫名多半落在 rest：切成 128 片，每个生僻字只拉一片约 20 KB
  {
    id: 'song',
    family: 'Maoxiang Fangsong',
    weight: '400 900',
    pkg: '@fontpkg/zhuque-fangsong-technical-preview',
    file: 'ZhuqueFangsong-Regular.ttf',
    licenseFile: path.join(ROOT, 'lib', 'card', 'fonts', 'licenses', 'OFL-ZhuqueFangsong.txt'),
    css: path.join(WEB_DIR, 'song.css'),
    license: path.join(WEB_DIR, 'OFL-ZhuqueFangsong.txt'),
    sets: TITLE_SETS,
    // 空格也由它出，总高与楷体相同：不写的话行高和基线落到系统字体上，按钮里的字会比框的正中高出近 2 px，
    // 和同一行的楷体下拉、选项对不齐。两种字的字面中心只差约 0.006em，按这个差量配平，都落在框的正中
    spaceIn: 'title',
    metrics: 'ascent-override:97.6%;descent-override:20.8%',
    restBlocks: 128,
  },
]

// 字体支持不了、也不需要支持的字符：空白与不可见控制符
export function isIgnorableChar(ch) {
  const cp = ch.codePointAt(0)
  return cp <= 0x20 || (cp >= 0x7f && cp <= 0xa0) || cp === 0x200b || cp === 0x200c || cp === 0x200d || cp === 0xfeff || cp === 0x3000
}
