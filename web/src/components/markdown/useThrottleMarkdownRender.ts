import { useEffect, useRef, useState } from 'react'

/**
 * 两次更新的最短间隔：把过快到达的增量合并成一次渲染，避免每个 token 都
 * 触发一次完整的 Markdown 解析。
 *
 * 只做「下限」节流，不按渲染耗时放大、也不设长上限——曾经的
 * MAX_WAIT=2000ms + 耗时 ×2 会把流式回答压成「每 2 秒刷一大段」。
 */
const MIN_INTERVAL = 50

/**
 * 流式过程中按最短间隔节流 Markdown 内容：
 * - 距上次提交超过 MIN_INTERVAL 时立即提交（跟手、流畅）；
 * - 未到时间则挂一个定时器，到点提交**最新**内容。
 *
 * 关键点：定时器回调里读 ref 而不是闭包，否则等待期间到达的新内容会被
 * 旧闭包覆盖，造成丢字（实测「你好，世界！」被吞成「好界」）。
 * 关闭节流时直接返回最新内容。
 */
export const useThrottleMarkdownRender = (content: string, enable: boolean, minInterval = 0) => {
  const interval = Math.max(minInterval, enable ? MIN_INTERVAL : 0)
  const [output, setOutput] = useState(content)
  const contentRef = useRef(content)
  const outputRef = useRef(content)
  const timerRef = useRef(0)
  const lastAtRef = useRef(0)

  // 始终让 ref 指向最新内容，供定时器回调读取
  contentRef.current = content

  useEffect(() => {
    if (!enable || content === outputRef.current) {
      return
    }
    const elapsed = performance.now() - lastAtRef.current
    if (elapsed >= interval) {
      lastAtRef.current = performance.now()
      outputRef.current = content
      setOutput(content)
      return
    }
    if (timerRef.current !== 0) {
      window.clearTimeout(timerRef.current)
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = 0
      lastAtRef.current = performance.now()
      const latest = contentRef.current
      outputRef.current = latest
      setOutput(latest)
    }, interval - elapsed)
    return () => {
      if (timerRef.current !== 0) {
        window.clearTimeout(timerRef.current)
        timerRef.current = 0
      }
    }
  }, [content, enable, interval])

  return enable ? output : content
}
