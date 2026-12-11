// 测试用入口：把分享面板挂到页面上，由 Playwright 驱动。只在 e2e 里被 esbuild 打包，不属于应用代码。
import { createRoot, type Root } from 'react-dom/client'
import { ShareCardPanel, type ShareCardPanelProps } from '../../components/share'

declare global {
  interface Window {
    mountShare: (props: ShareCardPanelProps) => void
    updateShare: (props: ShareCardPanelProps) => void
    __photoFromBase64: (b64: string, type: string) => Blob
  }
}

let root: Root | null = null
window.mountShare = (props) => {
  const el = document.getElementById('share-root')!
  root = createRoot(el)
  root.render(<ShareCardPanel {...props} />)
}
window.updateShare = (props) => root?.render(<ShareCardPanel {...props} />)
window.__photoFromBase64 = (b64, type) => {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type })
}
