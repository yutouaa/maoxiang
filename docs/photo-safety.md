# 照片安全处理（T4-5）

用户上传的猫照片只在服务端内存里过一遍，不落盘、不进日志、不进记录。流程在 `createVisionAdapter.analyze` 里：

1. **入口校验**（T1 的 `uploadPhoto`）：2 MB 上限、魔数与声明的 MIME 一致。
2. **解码再编码**（`lib/vision/sanitize.ts`，sharp）：
   - 重新编码成 JPEG（质量 85），**输出不带任何元数据**：EXIF、GPS、相机型号、ICC 配置都不会进去；
   - 按 EXIF 方向转正，转正后方向标记也不留；
   - 解码前限制 600 万像素（`MAX_INPUT_PIXELS`；网页端上传前已把长边压到 1280，到不了），不收隔行扫描或 16 位的 PNG，挡住「很小的文件解出巨大画面」的解压炸弹；超限、不收的编码与无法解码都记 `unreadable`，不调用模型；
   - 长边缩到 1280 以内（`MAX_LONG_EDGE`，只缩不放），既省传给模型的 token，也少带细节；
   - 透明通道铺白底；动图只取第一帧。
3. **发给模型的是处理后的字节**，原始字节处理完即丢弃；质检与抽取共用同一份处理结果。
4. **不宜内容**：不另调一次模型，由质检提示词多问一项「不宜内容」，模型判定为真则 `rejected` 加 `unsafe_content`；质检超时、模型不可用或回答不合格式一律失败即关闭（`rejected` 加 `check_unavailable`，`quality.safe` 为 `false`）。
5. **日志**：`lib/platform/log.ts` 的脱敏会抹掉 `photo`、`image`、`bytes`、`dataUrl` 等键与字符串里的 data URL；`lib/vision` 自己不写日志，返回值里没有图片字节。

## 测什么

`tests/vision-sanitize.test.ts`：

- 构造带 GPS 与相机型号的 JPEG，处理后用 sharp 读元数据确认没有 `exif`、`icc`，并在输出字节里搜不到 `Exif`、`GPS`、相机型号；
- 方向转正、缩放、不放大、透明铺白、像素炸弹被拒、隔行与 16 位 PNG 被拒、非图片与被截断的图被拒；
- 处理前后临时目录与工作目录里没有新增图片文件；
- 发给模型的 data URL 解出来确实是没有元数据的 JPEG，不是原始字节；
- 不宜内容与质检超时的用例在 `tests/vision-inspect.test.ts`（脚本化假模型回放，不下载任何违规图）。

任务书写的「exiftool 查输出无 GPS」：容器里没有 exiftool，用 sharp 读元数据加字节搜索代替，效果等价。

## 没有覆盖的

- 模型自检不是内容审核服务：它能挡明显的不宜内容，挡不住所有；是否再接专门的审核接口，由产品决定，不在本任务范围。
- sharp 的 libvips 有进程内操作缓存，解码后的像素可能在内存里停留到缓存淘汰；不落盘，但不是「立刻清零」。
