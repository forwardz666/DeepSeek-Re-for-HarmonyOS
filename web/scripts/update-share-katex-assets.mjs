import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// 生成独立分享 HTML 需要的 KaTeX 样式（woff2 字体以 data URL 内嵌，离线可用）。
// 运行：node scripts/update-share-katex-assets.mjs
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'node_modules/katex/dist')
let css = readFileSync(path.join(dist, 'katex.min.css'), 'utf8')

let fonts = 0
css = css.replace(
  /src:url\(fonts\/([^)]+\.woff2)\) format\("woff2"\),url\(fonts\/[^)]+\.woff\) format\("woff"\),url\(fonts\/[^)]+\.ttf\) format\("truetype"\)/g,
  (_, file) => {
    const base64 = readFileSync(path.join(dist, 'fonts', file)).toString('base64')
    fonts += 1
    return `src:url(data:font/woff2;base64,${base64}) format("woff2")`
  }
)
const leftover = css.match(/url\(fonts\//g)
if (leftover) {
  throw new Error(`KaTeX CSS still has ${leftover.length} unresolved font URLs`)
}

const target = path.join(root, 'src/services/share')
mkdirSync(target, { recursive: true })
const source = `// 由 scripts/update-share-katex-assets.mjs 从 katex@0.16.22 生成，请勿手改。
// 独立 HTML 导出时按需内联（仅在对话含公式时使用），woff2 字体已转成 data URL。

export const KATEX_CSS = ${JSON.stringify(css)}
`
writeFileSync(path.join(target, 'katexAssets.ts'), source)
console.log(`wrote katexAssets.ts (${fonts} fonts, ${source.length} chars)`)
