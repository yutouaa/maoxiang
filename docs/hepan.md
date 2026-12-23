# 猫猫合盘与家庭座次

两只起过盘的合一合，或 2 到 5 只排出家里谁当家。页面在 `/{species}/hepan`，首页有入口。不调模型、不落库。

## 规则

- 数据：`species/<id>/hepan.json`（页面文字、关系称号、评语、座次题和名次叫法）。没有这个文件的物种就没有这项玩法。
- 合盘 `lib/hepan/pair.ts`：关系先看年支，年支没有关系再看日支，同一柱按冲、合、刑、害、破取第一个。谁让着谁看两个日主：被克的让着克它的，生对方的让着被生的，同五行不分高下。两只都做过猫格测试时多一句相处点评（测验页把起了名字那只的社交结果记在本机，见 `components/hepan/social.ts`）。只知道出生年月的盘日柱是代用的，结果带 `rough`。
- 座次 `lib/hepan/seats.ts`：2 到 5 只，按座次题得分排；同分时依次看五行克、生、日柱在六十甲子里的先后、记录编号，与传入顺序无关。
- 古籍里没有两只之间关系的条文，这些结论一律标「推演」。

## 页面

`components/hepan`。可挑的名单是本机记的结果加账号名下的结果，同名只留最新一份。花色默认取照片识别出的毛色，可手改；本机存过同名那只的抠图就直接用；也可以临时放一张照片，在浏览器里抠，不上传、不写进本机存储。文字结论在浏览器里先算出来。

## 出图

`POST /api/{species}/hepan/card`，body `{ mode: "pair" | "seats", pets: [{ id, socialSide?, answers? }] }`，返回 1080×1440 PNG。盘面和名字由服务端按编号从记录里取；记录不在返回 404。限流：每个来源每分钟 20 张，全局同时 2 张；等名额的已有 16 个时回 503（`error.code` 为 `busy`，带 `Retry-After`），客户端中途断开的排队请求不再出图（回 499，没人读）。版式在 `lib/card/hepan.ts`，和认定书用同一套页眉、方印与页脚；底图 `lib/card/art/cert-bg.jpg`（合盘）与 `seats-bg.jpg`（座次），由 `node scripts/art/card.mjs` 拼成。接口出的图里没有照片，照片由 `lib/card/compose.ts` 的 `composePair`、`composeSeats` 在浏览器里贴上去，摆法在 `lib/card/geometry.ts` 的 `HEPAN_SCENE`。
