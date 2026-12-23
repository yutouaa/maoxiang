// 版式树的结构约定（性能相关，像素由 render.test.ts 的基线与 png.test.ts 兜底）：
// 整张底图写在根节点背景上而不是 <img>；双线金框是实心色带而不是 border。
import { describe, expect, it } from 'vitest'
import { backdrop, buildCardTree, buildOgTree, frame, type CardLayoutInput, type El } from '../../lib/card/template'
import { CARD_HEIGHT, CARD_WIDTH, OG_HEIGHT, OG_WIDTH } from '../../lib/card/geometry'
import { sample } from './samples'

const palette = { gold: '#c39a4e', goldDim: '#9a7a3a' }

function walk(node: unknown, visit: (n: El) => void) {
  if (Array.isArray(node)) return node.forEach((c) => walk(c, visit))
  if (node && typeof node === 'object' && 'props' in node) {
    visit(node as El)
    walk((node as El).props.children, visit)
  }
}

function layout(backdropUri: string | null): CardLayoutInput {
  return {
    model: sample(),
    theme: {
      brand: { name: '站名', tagline: '副题' },
      labels: { year: '年', month: '月', day: '日', disclaimer: '声明', scan: '扫码', fallbackName: '无名', fateSuffix: '命' },
      palette: { ink: '#111111', ink2: '#222222', paper: '#eeeeee', paperDim: '#cccccc', gold: palette.gold, goldDim: palette.goldDim, cinnabar: '#aa2222', elements: { 木: '#1', 火: '#2', 土: '#3', 金: '#4', 水: '#5' } },
    } as unknown as CardLayoutInput['theme'],
    backdropUri,
    sceneUri: 'data:image/jpeg;base64,AAAA',
    silhouetteUri: null,
    qrUri: 'data:image/png;base64,BBBB',
    nameSize: 60,
    quote: null,
  }
}

describe('整张底图是根节点的背景，不是 <img>', () => {
  const cases: [string, (i: CardLayoutInput) => El, number, number][] = [
    ['主卡', buildCardTree, CARD_WIDTH, CARD_HEIGHT],
    ['og 图', buildOgTree, OG_WIDTH, OG_HEIGHT],
  ]
  for (const [name, build, w, h] of cases) {
    it(`${name}：有底图时设 backgroundImage 与整幅的 backgroundSize，树里没有指向底图的 <img>`, () => {
      const tree = build(layout('data:image/jpeg;base64,BACKDROP'))
      expect(tree.props.style).toMatchObject({ backgroundImage: 'url(data:image/jpeg;base64,BACKDROP)', backgroundSize: `${w}px ${h}px`, backgroundColor: '#111111' })
      const imgs: string[] = []
      walk(tree, (n) => n.type === 'img' && imgs.push(String(n.props.src)))
      expect(imgs.some((s) => s.includes('BACKDROP'))).toBe(false)
    })

    it(`${name}：没有底图时不设背景，只剩纯色底`, () => {
      const tree = build(layout(null))
      expect(tree.props.style).not.toHaveProperty('backgroundImage')
      expect(tree.props.style).not.toHaveProperty('backgroundSize')
      expect(tree.props.style).toMatchObject({ backgroundColor: '#111111' })
    })
  }

  it('backdrop()：null 与空串都不产生样式', () => {
    expect(backdrop(null, 10, 20)).toEqual({})
    expect(backdrop('', 10, 20)).toEqual({})
    expect(backdrop('data:x', 10, 20)).toEqual({ backgroundImage: 'url(data:x)', backgroundSize: '10px 20px' })
  })
})

describe('双线金框是实心色带', () => {
  it('两道框各四条，没有 border；颜色不透明；坐标与尺寸都是整数', () => {
    const strips = frame({ palette }, 1080, 1440, 30)
    expect(strips).toHaveLength(8)
    for (const s of strips) {
      const st = s.props.style!
      expect(st).not.toHaveProperty('border')
      expect(st.backgroundColor).toBe(palette.goldDim)
      for (const k of ['left', 'top', 'width', 'height']) expect(Number.isInteger(st[k]), `${k}=${st[k]}`).toBe(true)
    }
  })

  it('外框 2px、内框 1px，外缘与原来的 border 版同一个矩形：左右各留 inset，上下同理', () => {
    const [outer, inner] = [frame({ palette }, 1080, 1440, 30).slice(0, 4), frame({ palette }, 1080, 1440, 30).slice(4)]
    const box = (strips: El[]) => {
      const rects = strips.map((s) => s.props.style as { left: number; top: number; width: number; height: number })
      return {
        left: Math.min(...rects.map((r) => r.left)),
        top: Math.min(...rects.map((r) => r.top)),
        right: Math.max(...rects.map((r) => r.left + r.width)),
        bottom: Math.max(...rects.map((r) => r.top + r.height)),
        thickness: Math.min(...rects.map((r) => Math.min(r.width, r.height))),
      }
    }
    expect(box(outer)).toEqual({ left: 30, top: 30, right: 1050, bottom: 1410, thickness: 2 })
    expect(box(inner)).toEqual({ left: 40, top: 40, right: 1040, bottom: 1400, thickness: 1 })
  })

  it('四条色带互不重叠（半透明叠加不会出现，也省得算两次）', () => {
    const rects = frame({ palette }, 1200, 630, 20).map((s) => s.props.style as { left: number; top: number; width: number; height: number })
    const overlap = (a: (typeof rects)[number], b: (typeof rects)[number]) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(overlap(rects[i], rects[j]), `${i} 与 ${j}`).toBe(false)
  })
})
