// 开发用：把样例卡渲染到 .data/card-preview/，肉眼检查版式。
//   npx tsx scripts/card/preview.ts
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { renderCard } from '../../lib/card/render'
import { BASELINE } from '../../tests/card/samples'

const out = path.join(process.cwd(), '.data', 'card-preview')
mkdirSync(out, { recursive: true })
for (const [key, model] of Object.entries(BASELINE)) {
  for (const variant of ['card', 'og'] as const) {
    const r = await renderCard(model, variant)
    const file = path.join(out, `${key}-${variant}.png`)
    writeFileSync(file, r.png)
    console.log(`${key}-${variant}: ${(r.png.length / 1024).toFixed(0)} KB, 布局 ${r.timings.layoutMs.toFixed(0)}ms + satori ${r.timings.satoriMs.toFixed(0)}ms + resvg+PNG ${r.timings.resvgMs.toFixed(0)}ms${r.overflows.length ? '，溢出：' + JSON.stringify(r.overflows) : ''}`)
  }
}
