import { memo, startTransition, useEffect, useMemo, useRef, useState } from 'react'
import { android } from '../../app/android.js'
import { diagRenderCommit } from '../../services/diagStore.js'
import type { Source } from '../../services/chat/view.js'
import { toMdAst } from '../../services/markdown/parse.js'
import {
  parseOffMainThread,
  type ParsedMarkdown,
} from '../../services/markdown/parseOffMainThread.js'
import { MarkdownAstRenderer } from './MarkdownAstRenderer.js'
import { useThrottleMarkdownRender } from './useThrottleMarkdownRender.js'
import './markdown.css'
import './highlight.css'

const ANDROID_STREAM_INTERVAL = 50

/**
 * 渲染链路：节流 → 解析 AST → 渲染。
 * 传入 sources 时把正文里的 [citation:N] 渲染为角标。
 */
export const Markdown = memo(function Markdown({
  content,
  loading,
  cacheKey,
  className,
  disableLink,
  sources,
}: {
  content: string
  loading: boolean
  cacheKey: string
  className?: string
  disableLink: boolean
  sources?: Source[]
}) {
  const throttledMarkdown = useThrottleMarkdownRender(
    content,
    loading,
    android ? ANDROID_STREAM_INTERVAL : 0
  )
  const options = useMemo(() => ({ sources, disableLink }), [sources, disableLink])
  // 流式阶段：只用节流后的文本，不做任何 Markdown 解析。
  const request = useMemo(
    () => ({ content: throttledMarkdown, options, key: cacheKey }),
    [throttledMarkdown, options, cacheKey]
  )
  const [workerFailed, setWorkerFailed] = useState(false)
  const [parsed, setParsed] = useState<{ request: typeof request; result: ParsedMarkdown }>()
  const busy = useRef(false)
  const workerKey = useRef<string>()
  /** 上一次渲染提交的时间，用于统计单次渲染间隔（不是组件挂载时长） */
  const lastRenderAtRef = useRef<number>(Date.now())
  // 只有非流式（含流式结束后的收尾）才解析；worker 失败后退回主线程同步解析。
  const useWorker = Boolean(
    android && !workerFailed && request.content && (loading || workerKey.current === cacheKey)
  )
  const syncAst = useMemo(
    () => (!useWorker && request.content ? toMdAst(request.content, request.options) : null),
    [request, useWorker]
  )
  const lastSync = useRef<{ request: typeof request; ast: NonNullable<typeof syncAst> }>()

  useEffect(() => {
    if (!useWorker) {
      lastSync.current = syncAst ? { request, ast: syncAst } : undefined
      return
    }
    // 同一时刻只跑一个解析任务；解析期间到达的新文本不阻塞显示——
    // 界面继续用上一版 AST，解析完成后会由 effect 重跑补上最新内容。
    if (busy.current || parsed?.request === request) {
      return
    }
    busy.current = true
    workerKey.current = cacheKey
    const previous = parsed?.request.key === request.key ? parsed.result : undefined
    const startedAt = Date.now()
    void parseOffMainThread(request.content, request.options, previous).then((result) => {
      busy.current = false
      console.info(
        `[ChatRender] 更新 长度=${request.content.length} 解析耗时=${Date.now() - startedAt}ms`
      )
      if (result) {
        startTransition(() => setParsed({ request, result }))
      } else {
        setWorkerFailed(true)
      }
    })
  }, [cacheKey, parsed, request, syncAst, useWorker])

  const matches = (candidate: typeof request | undefined) =>
    candidate?.key === cacheKey && candidate.options === options
  const previousAst = matches(parsed?.request) ? parsed?.result.ast : undefined
  const ast = useWorker
    ? (previousAst ?? (matches(lastSync.current?.request) ? lastSync.current?.ast : undefined))
    : syncAst

  // 与内置 DeepSeek 完全一致的渲染路径：节流 → 解析 → MarkdownAstRenderer。
  // 流式期间也走 Markdown（不再退化成纯文本），因此排版、代码高亮、
  // 思考区灰色样式都与内置一致，也不会出现未解析的 Markdown 符号。
  if (!request.content) {
    return null
  }
  const renderNow = Date.now()
  diagRenderCommit(request.content.length, renderNow - lastRenderAtRef.current)
  lastRenderAtRef.current = renderNow
  return ast ? (
    <MarkdownAstRenderer
      key={cacheKey}
      className={className}
      ast={ast}
      loading={loading || (useWorker && parsed?.request !== request)}
    />
  ) : null
})
