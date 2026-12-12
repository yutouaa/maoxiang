'use client'

// 结果页「分享位」的组件：展示服务端出的分享卡（剪影版），有照片时在浏览器里合成带照片的版本。
// 照片规则：照片只在本组件与 lib/card/compose.ts 里被读、被画；不上传、不保存、不进日志。
// 所以这里不调用 fetch：分享卡图用 <img> 加载，合成用已解码的 <img> 当模板。
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { composeCardWithPhoto, templateToBlob } from '@/lib/card/compose'
import { DEFAULT_SHARE_LABELS, type ShareLabels } from './labels'

export interface ShareCardPanelProps {
  species: string
  /** 结果编号 */
  id: string
  /** 前处理后的照片（T2-2 输出的 Blob）。不传就只展示剪影版。 */
  photo?: Blob | null
  labels?: Partial<ShareLabels>
  className?: string
}

interface Composed {
  photo: Blob
  template: HTMLImageElement
  blob: Blob
  url: string
}

const subscribeNothing = () => () => {}
const isWeChat = () => /MicroMessenger/i.test(navigator.userAgent)
const canShareFiles = () => typeof navigator.canShare === 'function' && typeof navigator.share === 'function'

export function ShareCardPanel({ species, id, photo = null, labels, className }: ShareCardPanelProps) {
  const L = { ...DEFAULT_SHARE_LABELS, ...labels }
  const cardUrl = `/api/${species}/card/${id}.png`
  const fileName = `maoxiang-${id}.png`

  const [template, setTemplate] = useState<{ url: string; img: HTMLImageElement } | null>(null)
  const [loadFailedUrl, setLoadFailedUrl] = useState<string | null>(null)
  const [wantPhoto, setWantPhoto] = useState(true)
  const [composed, setComposed] = useState<Composed | null>(null)
  const [failedPhoto, setFailedPhoto] = useState<Blob | null>(null)
  const urlRef = useRef<string | null>(null)
  const composedRef = useRef<Composed | null>(null)

  // 浏览器能力：服务端渲染时为 false，水合后再变，避免水合不一致
  const wechat = useSyncExternalStore(subscribeNothing, isWeChat, () => false)
  const shareable = useSyncExternalStore(subscribeNothing, canShareFiles, () => false)

  // 1. 加载服务端卡片（普通的 <img> 请求，会进浏览器缓存，预览与合成共用）
  useEffect(() => {
    let cancelled = false
    const img = new Image()
    img.src = cardUrl
    img.decode().then(
      () => !cancelled && setTemplate({ url: cardUrl, img }),
      () => !cancelled && setLoadFailedUrl(cardUrl),
    )
    return () => {
      cancelled = true
    }
  }, [cardUrl])

  const templateImg = template?.url === cardUrl ? template.img : null

  // 2. 有照片且卡片已就绪时，在浏览器里合成（合成过程不发任何网络请求）
  useEffect(() => {
    if (!photo || !templateImg || !wantPhoto) return
    // 已经为这张照片、这张卡合成过，切回来时直接用，不重复合成
    if (composedRef.current?.photo === photo && composedRef.current.template === templateImg) return
    let cancelled = false
    composeCardWithPhoto({ template: templateImg, photo }).then(
      (blob) => {
        if (cancelled) return
        const url = URL.createObjectURL(blob)
        setComposed({ photo, template: templateImg, blob, url })
      },
      () => !cancelled && setFailedPhoto(photo),
    )
    return () => {
      cancelled = true
    }
  }, [photo, templateImg, wantPhoto])

  // 3. 合成结果的 blob 地址用完要释放
  useEffect(() => {
    const prev = urlRef.current
    composedRef.current = composed
    urlRef.current = composed?.url ?? null
    if (prev && prev !== composed?.url) URL.revokeObjectURL(prev)
  }, [composed])
  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    },
    [],
  )

  const current = composed && composed.photo === photo && composed.template === templateImg && wantPhoto ? composed : null
  const failed = photo !== null && failedPhoto === photo
  const composing = !!photo && wantPhoto && !!templateImg && !current && !failed
  const loadFailed = loadFailedUrl === cardUrl
  const src = current?.url ?? cardUrl

  async function onShare() {
    if (!templateImg) return
    const blob = current?.blob ?? (await templateToBlob(templateImg))
    const file = new File([blob], fileName, { type: 'image/png' })
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: L.title })
      } catch {
        // 用户取消分享不算错误
      }
    }
  }

  return (
    <section className={className} aria-label={L.title} data-testid="share-card-panel">
      <div className="mx-auto w-full max-w-sm">
        {loadFailed ? (
          <p role="alert" className="rounded border border-line p-4 text-center text-paper-dim">
            {L.loadFailed}
          </p>
        ) : (
          // 图没到之前先占好 3:4 的底色；到了像一张牌落下来
          <div className="aspect-[3/4] w-full rounded bg-ink-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- 动态生成的 PNG 与 blob 地址，不适合 next/image */}
            <img src={src} alt={L.imageAlt} width={1080} height={1440} className="card-drop h-auto w-full rounded border border-line" data-testid="share-card-image" data-composed={current ? 'true' : 'false'} />
          </div>
        )}
        <p className="mt-2 min-h-5 text-center text-sm text-paper-dim" role="status" aria-live="polite">
          {!templateImg && !loadFailed ? L.loading : composing ? L.composing : failed ? L.composeFailed : ''}
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
        <a
          href={src}
          download={fileName}
          aria-disabled={!templateImg}
          className="rounded border border-gold px-4 py-2 text-gold hover:bg-gold/10 aria-disabled:pointer-events-none aria-disabled:opacity-40"
        >
          {L.save}
        </a>
        {shareable && (
          <button type="button" onClick={onShare} disabled={!templateImg} className="rounded border border-line px-4 py-2 text-paper hover:bg-paper/10 disabled:opacity-40">
            {L.share}
          </button>
        )}
        {photo && (
          <button type="button" onClick={() => setWantPhoto((v) => !v)} aria-pressed={wantPhoto} className="rounded border border-line px-4 py-2 text-paper hover:bg-paper/10">
            {wantPhoto ? L.silhouetteOnly : L.withPhoto}
          </button>
        )}
      </div>

      <p className="mt-3 text-center text-xs text-paper-dim">
        {photo ? `${L.privacy} ` : ''}
        {wechat ? L.wechatHint : ''}
      </p>
    </section>
  )
}
