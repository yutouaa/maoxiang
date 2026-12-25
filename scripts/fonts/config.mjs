// 字体管线配置（T6-1）。
// 源字体：分享卡的宋体来自 @expo-google-fonts/noto-serif-sc（完整 TTF），都是 OFL-1.1。网页标题用两款小楷：用户给的「宋仁宗内府小楷」（scripts/fonts/src/ 里的 TTF）为主，
// 它没有的、画错的、画成繁体的字由 @fontpkg/slideyouran 的「演示悠然小楷」补；这两款是作者声明免费商用，不是开源许可（见 THIRD_PARTY_NOTICES.md）。
// 楷体来自 @fontsource/lxgw-wenkai（整套字形的单个 woff2，由 subset-font 解出后裁成 TTF；注意 @fontsource 的多数包和 lxgw-wenkai-webfont 是按区间切片的，不能当源），OFL-1.1。
// 输出：
//   lib/card/fonts/*.ttf          供 satori（服务端出图）使用，不支持 WOFF2
//   lib/card/fonts/*.glyphs.txt   输出字体实际覆盖的字符表（运行时用来过滤猫名）
//   public/fonts/kai.css、song.css、*.woff2  网页楷体与标题小楷，按 unicode-range 分片（见 web.mjs；许可文本一并放在同目录）

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const TTF_DIR = path.join(ROOT, 'lib', 'card', 'fonts')
export const WEB_DIR = path.join(ROOT, 'public', 'fonts')
export const MANIFEST = path.join(TTF_DIR, 'manifest.json')

// 改动本数字会让 ensure 重新构建。web.mjs 的代码与规则（取字规则、分片方式）不进输入指纹，改了它们要同时改这个数字（page-chars.mjs、fit.mjs、squeeze.mjs 也是）
export const PIPELINE_VERSION = 10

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
//   pkg、file、licenseFile  字体源：devDependencies 里的包与包内文件、许可文件（包里没附许可文本的，写仓库里那份的绝对路径）。源就在仓库里的不写 pkg，file 写绝对路径
//   css、license  输出的声明文件与许可文本；css 路径相同的几项写进同一个文件
//   accept        可选，(字) => 是否由这个面来写。不收的字不进任何一片，也不在 unicode-range 里，浏览器直接去找字体栈里的下一个
//   taken         可选，Set：字体栈里排在它前面的面已经写了的字。也不进分片，但区间不必为它们断开（轮不到问这个面）
//   fit           可选，{ scale, dx, dy, tolerance }：把字放大、挪正，字宽统一成一个 em，再精简轮廓（见 fit.mjs）。只有裸 TrueType 能用，排版特性不保留
//   squeeze       可选，两个全角标点挨着时前一个收掉多少（em，见 squeeze.mjs）。写标点的面才用得上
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

// 标题字（小楷）的常用字集：lore 是古籍引文与雅号用字，其余三片是界面短句、标题、干支，按页面分：
// 首页与起盘页只要 title；账号、关于、测验这几页再加 shared；结果页三片都要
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

const HAN = /\p{Script=Han}/u
/** 内府小楷里逐字看过、字形正确又是简体（或本来就不分繁简）的字。换了字体文件要重新核对，见 docs/card-fonts.md「网页字体」 */
export const NEIFU_CHARS = new Set(fs.readFileSync(path.join(ROOT, 'scripts', 'fonts', 'neifu-chars.txt'), 'utf8').replace(/\s/g, ''))
const KAI_METRICS = 'ascent-override:98%;descent-override:20.4%'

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
    squeeze: 0.5,
    // 霞鹜文楷的字在行里偏上，标签和按钮里看着不居中。总高不变，把字整体放低约 0.05em
    metrics: KAI_METRICS,
    restBlocks: 96,
  },
  // 网页标题：用户给的「宋仁宗内府小楷」。文件是 0.1 版，GB2312 只有三千多字，其中一些画错了（「从」画成「以」、「汪」画成「迋」）、「说」是空白、
  // 许多简体字画成繁体，所以只收 neifu-chars.txt 里逐字核对过的那些，其余由下面的 youran 补。标点、数字、英文字母两个面都不收，由楷体出，
  // 行高和基线也就由楷体定（「第一个区间里含空格的字体」），按钮和标签里的字和旁边的正文对得齐。
  // id 沿用 song（网址、样式类名 font-song 与测试都认它）。只有一个字重，声明成 400 到 900，浏览器不人工加粗。
  // 字面只占字框六成，放大 1.45 倍才和楷体正文一般大
  {
    id: 'song',
    family: 'Maoxiang Neifu',
    weight: '400 900',
    file: path.join(ROOT, 'scripts', 'fonts', 'src', 'SongRenzongNeifuXiaokai-0.1.ttf'),
    licenseFile: path.join(ROOT, 'lib', 'card', 'fonts', 'licenses', 'NOTICE-Xiaokai.txt'),
    css: path.join(WEB_DIR, 'song.css'),
    license: path.join(WEB_DIR, 'NOTICE-Xiaokai.txt'),
    sets: TITLE_SETS,
    accept: (ch) => NEIFU_CHARS.has(ch),
    fit: { scale: 1.45, dx: -0.225 },
    metrics: KAI_METRICS,
    restBlocks: 32,
  },
  // 补字：演示悠然小楷，和上面那款都是毛笔小楷，GB2312 全有，简体。只写上面那款不收的汉字
  {
    id: 'youran',
    family: 'Maoxiang Youran',
    weight: '400 900',
    pkg: '@fontpkg/slideyouran',
    file: '演示悠然小楷.ttf',
    licenseFile: path.join(ROOT, 'lib', 'card', 'fonts', 'licenses', 'NOTICE-Xiaokai.txt'),
    css: path.join(WEB_DIR, 'song.css'),
    license: path.join(WEB_DIR, 'NOTICE-Xiaokai.txt'),
    sets: TITLE_SETS,
    accept: (ch) => HAN.test(ch),
    taken: NEIFU_CHARS,
    // 它的轮廓是描出来的，一个字有近七百个点；精简到看不出差别的程度，文件小一半多
    fit: { scale: 1.35, dy: 0.07, tolerance: 2 },
    metrics: KAI_METRICS,
    restBlocks: 128,
  },
]

// 字体支持不了、也不需要支持的字符：空白与不可见控制符
export function isIgnorableChar(ch) {
  const cp = ch.codePointAt(0)
  return cp <= 0x20 || (cp >= 0x7f && cp <= 0xa0) || cp === 0x200b || cp === 0x200c || cp === 0x200d || cp === 0xfeff || cp === 0x3000
}
