import type { Root } from 'mdast'
import type { MarkdownParseOptions } from './parse.js'

export type ParsedMarkdown = { id: number; ast: Root }
type ParseResponse = { id: number; ast?: Root; reused?: number }

let worker: Worker | undefined
let nextId = 0
/** 连续失败次数与下次允许重试的时间：失败后退避一段时间，而不是永久回退主线程 */
let failures = 0
let retryAt = 0
const pending = new Map<number, (response?: ParseResponse) => void>()

const resetWorker = (parser: Worker, startupTimer?: ReturnType<typeof setTimeout>) => {
  if (worker !== parser) {
    return
  }
  if (startupTimer !== undefined) {
    clearTimeout(startupTimer)
  }
  try {
    parser.terminate()
  } catch {
    // ignore
  }
  worker = undefined
  failures += 1
  retryAt = Date.now() + Math.min(30_000, 2_000 * 2 ** Math.min(failures - 1, 4))
  for (const resolve of pending.values()) {
    resolve()
  }
  pending.clear()
}

const getWorker = () => {
  if (worker) {
    return worker
  }
  const parser = new Worker(
    new URL(/* webpackChunkName: "markdown-parser" */ './parse.worker.ts', import.meta.url)
  )
  const startupTimer = setTimeout(() => resetWorker(parser, startupTimer), 4000)
  const reset = () => resetWorker(parser, startupTimer)
  parser.addEventListener('error', reset)
  parser.addEventListener('messageerror', reset)
  parser.addEventListener('message', ({ data }: MessageEvent<ParseResponse>) => {
    clearTimeout(startupTimer)
    // 收到过一条响应就视为 worker 可用：清零失败计数（下次真的挂了重新计时）
    failures = 0
    retryAt = 0
    const resolve = pending.get(data.id)
    pending.delete(data.id)
    resolve?.(data)
  })
  worker = parser
  return parser
}

export const parseOffMainThread = (
  content: string,
  options: MarkdownParseOptions,
  previous?: ParsedMarkdown
) =>
  new Promise<ParsedMarkdown | null>((resolve) => {
    // worker 刚失败过：退避期内直接回退主线程解析，到期后再试一次
    if (Date.now() < retryAt) {
      resolve(null)
      return
    }
    const id = ++nextId
    try {
      pending.set(id, (response) => {
        const ast = response?.ast
        if (!ast) {
          resolve(null)
          return
        }
        if (previous && response.reused) {
          ast.children = [...previous.ast.children.slice(0, response.reused), ...ast.children]
        }
        resolve({ id, ast })
      })
      getWorker().postMessage({ id, content, ...options, previousId: previous?.id })
    } catch {
      pending.delete(id)
      resolve(null)
    }
  })
