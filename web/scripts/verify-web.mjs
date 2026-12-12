#!/usr/bin/env node
/**
 * Web 层改动验证（本机为 HarmonyOS 设备时 rspack/TS7 不可用，故用 esbuild + 独立 tsc）。
 *
 * 用法：
 *   node scripts/verify-web.mjs
 *
 * 检查项：
 *   1. 改动文件逐个 esbuild 转换（语法 + 导入解析）
 *   2. 全量打包（等价于 rspack build 的可运行性验证）
 *   3. 行为断言（见 .verify/ 目录，需 tsc 或 esbuild 打包后执行）
 */
import { execFileSync } from 'node:child_process'
import { existsSync, statSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const esbuild = path.join(root, 'node_modules', '.bin', 'esbuild')

const run = (args) => execFileSync(esbuild, args, { cwd: root, encoding: 'utf8' })

const repoRoot = path.dirname(root)
const changed = execFileSync('git', ['-C', repoRoot, 'diff', '--name-only'], {
  encoding: 'utf8',
})
  .split('\n')
  .map((line) => line.trim())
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
