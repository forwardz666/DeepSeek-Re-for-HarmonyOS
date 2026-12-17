#!/usr/bin/env node
/**
 * 生成内置的 models.dev 供应商目录快照 src/data/modelsDevCatalog.ts。
 *
 * 用法：
 *   node scripts/update-models-dev-catalog.mjs                # 从 https://models.dev/api.json 拉取
 *   node scripts/update-models-dev-catalog.mjs --from file.json  # 从本地文件生成
 *
 * 只保留 App 用得到的字段，并用紧凑数组表示（HAP 里的 resfile 不压缩，体积要控住）：
 *   provider: { "<id>": [name, api|0, npm|0, models] }
 *   model:    { "<id>": [context, name|0, output|0, flags, [cost...]? ] }
 *     flags: bit0 reasoning / bit1 tool_call / bit2 vision（图片输入）
 *     cost:  [input, output, reasoning, cache_read, cache_write]（USD / 百万 token，缺省 null）
 * 过滤掉没有上下文长度、非文本输出、embedding 类模型。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const outFile = path.join(root, 'src', 'data', 'modelsDevCatalog.ts')

const fromIndex = process.argv.indexOf('--from')
const source = fromIndex >= 0 ? process.argv[fromIndex + 1] : 'https://models.dev/api.json'

const readSource = async () => {
  if (/^https?:\/\//i.test(source)) {
    const response = await fetch(source, { headers: { Accept: 'application/json' } })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} for ${source}`)
    }
    return await response.text()
  }
  return readFileSync(source, 'utf8')
}

const isEmbeddingModel = (id, entry) => {
  const text = `${id} ${entry.family ?? ''} ${entry.name ?? ''}`.toLowerCase()
  return text.includes('embedding') || text.includes('embed')
}

const COST_KEYS = ['input', 'output', 'reasoning', 'cache_read', 'cache_write']

const trimCost = (cost) => {
  if (!cost || typeof cost !== 'object') {
    return undefined
  }
  const values = COST_KEYS.map((key) =>
    typeof cost[key] === 'number' && Number.isFinite(cost[key]) ? cost[key] : null
  )
  return values.some((value) => value !== null) ? values : undefined
}

export const trimCatalog = (raw) => {
  const providers = {}
  let modelCount = 0
  for (const [providerId, provider] of Object.entries(raw ?? {})) {
    if (!provider || typeof provider !== 'object') {
      continue
    }
    const models = {}
    for (const [modelId, entry] of Object.entries(provider.models ?? {})) {
      if (!entry || typeof entry !== 'object') {
        continue
      }
      const limit = entry.limit ?? {}
      const context = limit.context
      if (!Number.isInteger(context) || context <= 0) {
        continue
      }
      if (isEmbeddingModel(modelId, entry)) {
        continue
      }
      const outputs = entry.modalities?.output
      if (Array.isArray(outputs) && outputs.length > 0 && !outputs.includes('text')) {
        continue
      }
      const inputs = Array.isArray(entry.modalities?.input) ? entry.modalities.input : []
      const flags =
        (entry.reasoning === true ? 1 : 0) |
        (entry.tool_call === true ? 2 : 0) |
        (inputs.includes('image') ? 4 : 0)
      const model = [
        context,
        typeof entry.name === 'string' && entry.name !== modelId ? entry.name : 0,
        Number.isInteger(limit.output) && limit.output > 0 ? limit.output : 0,
        flags,
      ]
      const cost = trimCost(entry.cost)
      if (cost) {
        model.push(cost)
      }
      models[modelId] = model
      modelCount += 1
    }
    if (Object.keys(models).length === 0) {
      continue
    }
    providers[providerId] = [
      provider.name || providerId,
      typeof provider.api === 'string' && provider.api ? provider.api : 0,
      typeof provider.npm === 'string' && provider.npm ? provider.npm : 0,
      models,
    ]
  }
  return { providers, providerCount: Object.keys(providers).length, modelCount }
}

const main = async () => {
  const text = await readSource()
  const raw = JSON.parse(text)
  const { providers, providerCount, modelCount } = trimCatalog(raw)
  const payload = JSON.stringify({ updatedAt: new Date().toISOString().slice(0, 10), providers })
  mkdirSync(path.dirname(outFile), { recursive: true })
  writeFileSync(
    outFile,
    [
      '// 由 scripts/update-models-dev-catalog.mjs 从 models.dev 生成，请勿手改。',
      '// 数据来源: https://models.dev/api.json',
      '',
      `export const MODELS_DEV_CATALOG_JSON = ${JSON.stringify(payload)}`,
      '',
    ].join('\n')
  )
  console.log(
    `已生成 ${path.relative(root, outFile)}：${providerCount} 个供应商 / ${modelCount} 个模型 / ${payload.length} 字节`
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
