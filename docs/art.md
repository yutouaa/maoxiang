# 画面素材：画卷、织物、照片

网页、分享卡、品牌图共用同一套画面：一卷工笔花卉草虫、一匹暗花红绫、一条织锦边，画里坐着一只真实照片抠出来的动物。没有代码画的插画。

## 文件

| 文件 | 内容 | 用在 |
|---|---|---|
| `public/art/scroll-wide.webp`（2720×1395）、`scroll-small.webp`（1520×780） | 花卉草虫长卷，绢色调浅，上沿淡进页面底色 | 首屏、起盘页、题头、圆窗、页脚；宽窄屏各用一张 |
| `public/art/foreground-v2.webp` | 从同一幅画里抠出来的两丛叶子和一丛草 | 盖在脚前（`PetPortrait plants`） |
| `public/art/damask.webp` | 暗花红绫，四边能无缝拼接 | 绛红的大色块（`.damask`、`.page-head`） |
| `public/art/brocade.webp` | 缠枝织锦，左右能无缝拼接 | `.fret` |
| `public/pets/<物种>/*.webp` | 默认照片：抠好的透明底图，头像是方图 | 见下 |
| `public/art/card-scene.webp` | 没有主角的窗口底画，与 `lib/card/art/card-scene.jpg` 同一张 | 浏览器里把自家的那只画进分享卡 |
| `lib/card/art/*.jpg`、`species/<物种>/assets/card/<毛色分组>.jpg` | 出图用的底图，由 `node scripts/art/card.mjs` 拼成 | 分享卡、链接预览图、品牌图 |

页面里不直接写图片地址，走 `app/theme.css` 的 `--art-scroll`、`--art-damask`、`--art-brocade`。

## 照片登记：`species/<id>/portraits.json`

`scene` 是坐在画卷里的那一位，`window` 是圆窗和深色块上的那一位（要浅色，压得住绛红），`faces` 是圆头像，`coats` 按毛色分组选图，键与 `card.json` 的 `silhouette.groups` 相同。`photos` 里登记每张图的地址、宽高和出处；主体被原图切断的一侧写进 `edge`，摆的时候那一侧要贴着画框。

读它用 `lib/portraits.ts` 的 `loadPortraits(species)`，只在服务端用。物种没有这个文件时返回 null，画面里空着那个位置，分享卡退回剪影。

换照片：放好图，改 `portraits.json`，跑 `node scripts/art/card.mjs`，把 `CARD_TEMPLATE_VERSION` 加一，更新卡片基线，并在 `THIRD_PARTY_NOTICES.md` 登记。`tests/t2/portraits.test.ts` 会查漏。

**换图请换新文件名，不要原位替换。** `/art/*`、`/pets/*`、`/icon.svg` 的缓存头是 `public, max-age=86400, stale-while-revalidate=604800`（`next.config.ts`）：浏览器一天内不再核对，原位替换会让缓存里最长一天的旧图与新的 `portraits.json` 宽高对不上（画面变形）。照片本来就要改 `portraits.json` 里的地址，`art/*.webp` 同理：新文件名、改引用（`app/theme.css` 的 `--art-*`、`ScrollArt`、`lib/card/scene.ts`）、旧文件留一两天再删。

## 透明底照片的瘦身（`-v2` 文件）

抠出来的照片是 VP8X + ALPH + VP8 的 webp，透明度（ALPH）占文件的一成到七成，原先编得很满。`scripts/art/repack-alpha.mjs` 只重打包透明度：颜色（VP8 块）一个字节不动，透明度压到 `alphaQuality` 那一档（约 56 层），每个像素最多差 2/255，再用 VP8L 无损流装回去。16 张合计 1,198,606 → 1,048,526 B（−12.5%），首页用到的三张（`black-longhair`、`white-odd-eyed`、`foreground`）少 24 KB。

```
node scripts/art/repack-alpha.mjs public/pets/cat/black-longhair.webp public/pets/cat/black-longhair-v2.webp 75
```

脚本自检颜色块相同、解码后透明度与预期逐字节相同。各张用的档：`black-longhair`、`calico-white`、`ginger-kitten`、`white-odd-eyed`、`cert-black`、`cert-orange` 75；`ginger-white-kitten`、`foreground`、`cert-blackwhite`、`cert-calico`、`cert-gray`、`cert-orangewhite`、`cert-tabby`、`cert-white` 78；`silver-tabby`、`tuxedo` 85（暗色毛的毛边在更低的档上，64×64 小块的相似度掉到 0.97 以下，所以取高一档）。

换完的验收按“看到的画面”算：原图与新图叠在黑、白、灰三种底上，亮度 SSIM ≥ 0.995、任意 64×64 小块 ≥ 0.97（步长 16 滑动），RGB 与色度 PSNR ≥ 40 dB，毛边（透明度 8~247）不出色边；再把毛边、胡须、耳尖放大 3 倍并排看。16 张全部过（最差小块 0.977）。

不要对不带透明的图（画卷、红绫、织锦、card-scene、头像）用这个办法：它们是一代有损编码，任何重编码在同样大小下都更差，要不走样就得大 16%~130%。

分享卡的底图（`lib/card/art`、`species/*/assets/card`）没有重拼：透明度最多差 2/255，拼出来的 JPEG 看不出区别，`CARD_TEMPLATE_VERSION` 没动。下回重拼时 `card.mjs` 读的就是 `-v2` 的文件。

没有 `-v2` 后缀的 16 个旧文件还留在仓库里（按上面“换图换新文件名”的规矩），2026-12-27 以后可以删。

## 换成用户自家的那只

用户选过照片，画里默认的那只就换成他自己的。抠图在浏览器里做（`components/pet-cutout`，见 [pet-cutout.md](pet-cutout.md)），这里只管画面：

- `components/art/PetPortrait.tsx`：每个位置都用它。给了 `species` 就会换；再给 `name`，只有名字对得上（同一只）才换；`round` 表示圆窗，没抠成的方形照片也能放。没有、没抠成、还没读出来时用 `portrait` 给的默认照片。
- `components/art/own-pet.ts`：`swapPet(species, photo, name)` 开始换，`restorePet(species)` 换回并删除，`nameOwnPet` 补记名字，`useOwnPet` 读。名字存在 localStorage 的 `maoxiang.own-pet.v1`，图存在 IndexedDB。没存过图的访客不打开 IndexedDB（`maoxiang.own-pet.stored` 标志，见 [pet-cutout.md](pet-cutout.md#安全与隐私)）。
- `components/art/PetSwapNote.tsx`：处理中、换好了、没抠成三种说明，加「换回默认的」按钮。选照片的地方、首页首屏、结果页题头各放一个。
- `lib/card/scene.ts`：`drawScene` 把抠好的图画进窗口底画，交给 `composeCardWithPhoto`，摆法和 `scripts/art/card.mjs` 一致。

| 位置 | 换的条件 | 没抠成时 |
|---|---|---|
| 首页首屏、起盘页、404 | 有抠好的图 | 默认照片 |
| 首页圆窗 | 有图 | 方形照片铺满圆窗 |
| 结果页题头 | 主人自己的结果，且名字对得上 | 按毛色配的默认照片 |
| 分享卡窗口（浏览器里合成） | 同上 | 照片铺满窗口 |

照片识别判定不是目标物种、有人入镜或不宜内容时，结果页会自动换回默认的。服务端出的分享卡和链接预览图不含用户的图。

## 处理办法

原图都先按内嵌的 ICC 转成 sRGB，否则粉色会发灰。

- **长卷**：用大半径模糊估出绢底的颜色，把底换成浅藕粉，颜料按与底色的距离保留原色，绢纹留六成。左边续了一截画上的空绢，正文后面的一只蚂蚱擦掉了。
- **红绫**：压暗到能放浅色字，去掉大块明暗，四边交叉淡化成可拼接的一块。
- **照片**：[rembg](https://github.com/danielgatis/rembg) 发布的 `isnet-general-use` 模型（Apache-2.0）出粗蒙版，[pymatting](https://github.com/pymatting/pymatting)（MIT）细化，胡须和飞毛都留得住。黑猫减了影棚的冷蓝，黑位略抬。
- **融进画里**：网页上由 CSS 完成（`.pet`）。照片收一点饱和度和反差，罩一层按轮廓裁的绢纹，身下加影子，脚前盖上画里的叶子。换成别的照片也是同一套处理。

## 出处与许可

画与织物是史密森尼学会开放藏品（CC0）。照片取自 Google Open Images 数据集，许可以数据集的标注为准（CC BY 2.0），必须署名：关于页末尾逐张列出，`THIRD_PARTY_NOTICES.md` 也有登记。
