'use client'

// 结果页「分享位」的组件：展示服务端出的分享卡（默认照片按毛色配），有自家的图时在浏览器里换上。
// 抠好的那只坐进画里；没抠成就把照片铺满窗口。
// 照片规则：照片只在本组件与 lib/card/compose.ts 里被读、被画；不上传、不保存、不进日志。
// 所以这里不调用 fetch：分享卡图用 <img> 加载，合成用已解码的 <img> 当模板。
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { composeCardWithPhoto, templateToBlob } from '@/lib/card/compose'
import { drawScene, SCENE_ART } from '@/lib/card/scene'
import type { PetCutout } from '../pet-cutout'
import { DEFAULT_SHARE_LABELS, type ShareLabels } from './labels'

export interface ShareCardPanelProps {
  species: string
  /** 结果编号 */
  id: string
  /** 前处理后的照片（T2-2 输出的 Blob）。和 pet 都不传就只展示默认的那一版。 */
  photo?: Blob | null
  /** 这台设备上存着的自家那只（components/pet-cutout） */
  pet?: PetCutout | null
  labels?: Partial<ShareLabels>
  className?: string
}

/** 放进卡里的东西：抠好的图优先，其次是这次选的照片，再次是上次存下的方形照片 */
type Subject = Blob | PetCutout

interface Composed {
  subject: Subject
  template: HTMLImageElement
  blob: Blob
  url: string
}

const subscribeNothing = () => () => {}
const isWeChat = () => /MicroMessenger/i.test(navigator.userAgent)
// 渐进增强：只有浏览器真能分享图片文件时才显示「分享」按钮。光有 navigator.share 不够（例如只能分享链接的桌面浏览器），
// 所以拿一个空的 PNG 文件问 canShare；不支持、抛错都当作没有，页面照常用「保存卡片」
const canShareFiles = () => {
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false
  try {
    return navigator.canShare({ files: [new File([], 'probe.png', { type: 'image/png' })] })
  } catch {
    return false
  }
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = src
  await img.decode()
  return img
}

async function composeSubject(template: HTMLImageElement, subject: Subject): Promise<Blob> {
  if (subject instanceof Blob) return composeCardWithPhoto({ template, photo: subject })
  if (subject.kind === 'photo') return composeCardWithPhoto({ template, photo: await loadImage(subject.url) })
  const [pet, back, front] = await Promise.all([subject.url, SCENE_ART.back, SCENE_ART.front].map(loadImage))
  return composeCardWithPhoto({ template, photo: drawScene({ pet, petSize: subject, back, front }), focusY: 1 })
}

export function ShareCardPanel({ species, id, photo = null, pet = null, labels, className }: ShareCardPanelProps) {
  const L = { ...DEFAULT_SHARE_LABELS, ...labels }
  const cardUrl = `/api/${species}/card/${id}.png`
  const fileName = `maoxiang-${id}.png`

  const [template, setTemplate] = useState<{ url: string; img: HTMLImageElement } | null>(null)
  const [loadFailedUrl, setLoadFailedUrl] = useState<string | null>(null)
  const [wantPhoto, setWantPhoto] = useState(true)
  const [composed, setComposed] = useState<Composed | null>(null)
  const [failedSubject, setFailedSubject] = useState<Subject | null>(null)
  const subject: Subject | null = pet?.kind === 'cutout' ? pet : (photo ?? pet)
  const [sharing, setSharing] = useState(false)
  const [shareFailed, setShareFailed] = useState(false)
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

  // 2. 有自家的图且卡片已就绪时，在浏览器里合成（照片不离开这台设备；只有底图从本站取）
  useEffect(() => {
    if (!subject || !templateImg || !wantPhoto) return
    // 已经为这张照片、这张卡合成过，切回来时直接用，不重复合成
    if (composedRef.current?.subject === subject && composedRef.current.template === templateImg) return
    let cancelled = false
    composeSubject(templateImg, subject).then(
      (blob) => {
        if (cancelled) return
        const url = URL.createObjectURL(blob)
        setComposed({ subject, template: templateImg, blob, url })
      },
      () => !cancelled && setFailedSubject(subject),
    )
    return () => {
      cancelled = true
    }
  }, [subject, templateImg, wantPhoto])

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

  const current = composed && composed.subject === subject && composed.template === templateImg && wantPhoto ? composed : null
  const failed = subject !== null && failedSubject === subject
  const composing = !!subject && wantPhoto && !!templateImg && !current && !failed
  const loadFailed = loadFailedUrl === cardUrl
  const src = current?.url ?? cardUrl

  async function onShare() {
    if (!templateImg || sharing) return
    setSharing(true)
    setShareFailed(false)
    try {
      const blob = current?.blob ?? (await templateToBlob(templateImg))
      const file = new File([blob], fileName, { type: 'image/png' })
      if (!navigator.canShare?.({ files: [file] })) throw new Error('当前环境不能分享图片文件')
      await navigator.share({ files: [file], title: L.title })
    } catch (err) {
      // 用户在系统分享面板里取消（AbortError）不算错误；其余情况在状态行提示，「保存卡片」仍然可用
      if (!(err instanceof DOMException && err.name === 'AbortError')) setShareFailed(true)
    } finally {
      setSharing(false)
    }
  }

  // 切换时清掉上次的失败：换回「放上照片」就是重试，重试期间要能看到「正在合成」
  function onToggle() {
    setFailedSubject(null)
    setWantPhoto((v) => !v)
  }

  return (
    <div role="group" className={className} aria-label={L.title} data-testid="share-card-panel">
      <div className="mx-auto w-full max-w-sm">
        {loadFailed ? (
          <p role="alert" className="border border-line p-4 text-center text-paper-dim">
            {L.loadFailed}
          </p>
        ) : (
          // 图没到之前先占好 3:4 的底色；到了像一张牌落下来
          <div className="aspect-[3/4] w-full bg-ink-3 shadow-(--shadow-sheet)">
            {/* eslint-disable-next-line @next/next/no-img-element -- 动态生成的 PNG 与 blob 地址，不适合 next/image */}
            <img
              src={src}
              alt={L.imageAlt}
              width={1080}
              height={1440}
              decoding="async"
              className="card-drop h-auto w-full"
              data-testid="share-card-image"
              data-composed={current ? 'true' : 'false'}
            />
          </div>
        )}
        <p className="mt-2 min-h-6 text-center text-sm leading-6 text-paper-dim" role="status" aria-live="polite">
          {!templateImg && !loadFailed ? L.loading : composing ? L.composing : failed ? L.composeFailed : shareFailed ? L.loadFailed : ''}
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-stretch justify-center gap-3">
        <a
          href={src}
          download={fileName}
          aria-disabled={!templateImg}
          onClick={(e) => {
            // aria-disabled 只是声明；卡片没就绪时回车也不该触发下载
            if (!templateImg) e.preventDefault()
          }}
          className="btn btn-primary"
        >
          {L.save}
        </a>
        {shareable ? (
          <button type="button" onClick={onShare} disabled={!templateImg || sharing} className="btn btn-secondary">
            {L.share}
          </button>
        ) : null}
        {subject ? (
          // 按钮文字本身就写明了动作（「不放照片」「放上照片」），不再叠 aria-pressed：两者一起读会自相矛盾
          <button type="button" onClick={onToggle} className="btn btn-secondary">
            {wantPhoto ? L.silhouetteOnly : L.withPhoto}
          </button>
        ) : null}
      </div>

      <p className="mt-3 text-center text-xs text-paper-dim">
        {subject ? `${L.privacy} ` : ''}
        {wechat ? L.wechatHint : ''}
      </p>
    </div>
  )
}
