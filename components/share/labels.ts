// 分享面板的默认文案。页面可以用 labels 属性整体或部分覆盖（页面文案归 species/<id>/copy.json）。
export interface ShareLabels {
  title: string
  loading: string
  loadFailed: string
  save: string
  share: string
  withPhoto: string
  silhouetteOnly: string
  composing: string
  composeFailed: string
  privacy: string
  wechatHint: string
  imageAlt: string
}

export const DEFAULT_SHARE_LABELS: ShareLabels = {
  title: '分享卡',
  loading: '正在生成分享卡……',
  loadFailed: '分享卡暂时生成不了，请稍后再试。',
  save: '保存卡片',
  share: '分享',
  withPhoto: '放上照片',
  silhouetteOnly: '不放照片',
  composing: '正在合成照片……',
  composeFailed: '照片合成失败，先用没放照片的这一版。',
  privacy: '照片只在你的浏览器里合成，不会上传，也不会保存。',
  wechatHint: '在微信里请长按图片保存。',
  imageAlt: '分享卡',
}
