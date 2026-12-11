// 测试用入口：直接暴露 composeCardWithPhoto，用任意照片做合成。只在 e2e 里被 esbuild 打包。
import { composeCardWithPhoto } from '../../lib/card/compose'

declare global {
  interface Window {
    composeFromBase64: (templatePng: string, photo: string, photoType: string) => Promise<string>
  }
}

function blobFromBase64(b64: string, type: string): Blob {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type })
}

window.composeFromBase64 = async (templatePng, photo, photoType) => {
  const template = await createImageBitmap(blobFromBase64(templatePng, 'image/png'))
  const out = await composeCardWithPhoto({ template, photo: blobFromBase64(photo, photoType) })
  const buf = new Uint8Array(await out.arrayBuffer())
  let s = ''
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return btoa(s)
}
