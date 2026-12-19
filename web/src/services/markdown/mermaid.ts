type Mermaid = typeof import('mermaid').default

let mermaidPromise: Promise<Mermaid> | null = null
let renderQueue = Promise.resolve()
let nextId = 0

const loadMermaid = () => {
  mermaidPromise ??= import('mermaid')
    .then((module) => module.default)
    .catch((error: unknown) => {
      mermaidPromise = null
      throw error
    })
  return mermaidPromise
}

/** 转义图片标签，对同一图中的全部标签生效。 */
const sanitizeMermaid = (code: string) => code.replace(/<((?:img|image)\s+)/gi, '&lt;$1')

/** 单张图渲染超时：超时返回 null，避免一张卡住的图把后面所有图都堵死 */
const RENDER_TIMEOUT_MS = 8000

const withTimeout = <T>(task: Promise<T>, ms: number): Promise<T | null> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(null), ms)
    task.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    )
  })

/** 串行执行初始化和绘制，避免不同图表互相覆盖 Mermaid 的全局配置。 */
export const renderMermaid = (
  code: string,
  dark: boolean,
  isCancelled: () => boolean
): Promise<string | null> => {
  const result = renderQueue.then(() =>
    withTimeout(
      (async () => {
        if (isCancelled() || !code.trim()) {
          return null
        }

        const mermaid = await loadMermaid()
        if (isCancelled()) {
          return null
        }

        mermaid.initialize({
          theme: dark ? 'dark' : 'default',
          securityLevel: 'strict',
          startOnLoad: false,
          suppressErrorRendering: true,
        })

        const { svg } = await mermaid.render(`standalone-mermaid-${nextId++}`, sanitizeMermaid(code))
        return isCancelled() ? null : svg
      })(),
      RENDER_TIMEOUT_MS
    )
  )

  // 某张图失败/超时不阻塞后续图表；调用方仍收到原始任务的错误。
  renderQueue = result.then(
    () => {},
    () => {}
  )
  return result
}
