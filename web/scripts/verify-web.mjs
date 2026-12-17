#!/usr/bin/env node
/**
 * Web 层改动验证（本机为 HarmonyOS 设备时 rspack/TS7 不可用，故用 esbuild）。
 *
 * 用法：
 *   node scripts/verify-web.mjs
 *
 * 检查项：
 *   1. 改动文件逐个 esbuild 转换（语法 + 导入解析）
 *   2. 全量打包（等价于 rspack build 的可运行性验证）
 *
 * 需要 devDependency esbuild（package.json 已声明）。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, statSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const esbuild = path.join(root, 'node_modules', '.bin', 'esbuild')
if (!existsSync(esbuild)) {
  console.error('未找到 esbuild：请先在 web/ 目录执行 pnpm install')
  process.exit(1)
}

const run = (args) => execFileSync(esbuild, args, { cwd: root, encoding: 'utf8' })

const repoRoot = path.dirname(root)
const git = (args) => {
  try {
    return execFileSync('git', ['-C', repoRoot, ...args], { encoding: 'utf8' })
  } catch {
    return ''
  }
}
// 同时覆盖已提交差异、暂存区与未跟踪文件；非 git 环境下降级为只做全量打包
const candidates = new Set(
  [
    ...git(['diff', '--name-only', 'HEAD']).split('\n'),
    ...git(['ls-files', '--others', '--exclude-standard']).split('\n'),
  ]
    .map((line) => line.trim())
    .filter(Boolean)
)
const changed = [...candidates]
  .filter((line) => line.startsWith('web/src/') && /\.(ts|tsx)$/.test(line))
  .map((line) => line.slice('web/'.length))

console.log(`检查 ${changed.length} 个改动文件`)
let failed = 0
for (const file of changed) {
  const target = path.join(root, file)
  if (!existsSync(target)) {
    continue
  }
  try {
    run([file, '--outfile=/dev/null', '--log-level=warning'])
  } catch (error) {
    failed += 1
    console.error(`FAIL ${file}`)
    console.error(String(error.stderr ?? error.message).slice(0, 1200))
  }
}

console.log('全量打包…')
try {
  run([
    'src/main.tsx',
    '--bundle',
    '--format=iife',
    '--platform=browser',
    '--target=chrome74,safari16',
    '--define:__API_ORIGIN__="https://api.deepseek.com"',
    '--loader:.css=empty',
    '--loader:.svg=empty',
    '--loader:.woff2=empty',
    '--loader:.woff=empty',
    '--loader:.ttf=empty',
    '--jsx=automatic',
    '--log-level=error',
    `--outfile=${path.join(root, '.verify-bundle.js')}`,
  ])
  const size = statSync(path.join(root, '.verify-bundle.js')).size
  console.log(`打包成功，${size} bytes`)
} catch (error) {
  failed += 1
  console.error('FAIL 全量打包')
  console.error(String(error.stderr ?? error.message).slice(0, 2000))
} finally {
  // 打包产物只是验证用的临时文件，不应留在工程里。
  for (const suffix of ['.js', '.css']) {
    const leftover = path.join(root, `.verify-bundle${suffix}`)
    if (existsSync(leftover)) {
      unlinkSync(leftover)
    }
  }
}

if (failed > 0) {
  console.error(`\n${failed} 项失败`)
  process.exit(1)
}
console.log('\n全部通过')
