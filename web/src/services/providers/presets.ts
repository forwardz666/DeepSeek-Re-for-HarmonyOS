/**
 * 预设服务商：常用服务商在 models.dev 目录里的条目，点一下就能带出
 * 接口地址、协议与模型列表（不用手动翻目录）。
 */

export type ProviderPreset = {
  /** models.dev 目录里的 provider id */
  catalogId: string
  title: string
  description: string
}

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  { catalogId: 'moonshotai', title: 'Kimi（Moonshot AI）', description: 'Kimi 系列模型' },
  { catalogId: 'zhipuai', title: '智谱 GLM', description: '智谱开放平台 GLM 系列' },
  { catalogId: 'zhipuai-coding-plan', title: '智谱编程套餐', description: 'GLM Coding Plan（国内）' },
  { catalogId: 'zai-coding-plan', title: 'Z.AI Coding Plan', description: 'GLM Coding Plan（国际）' },
  { catalogId: 'minimax-cn', title: 'MiniMax（国内）', description: 'MiniMax 系列模型（Anthropic 兼容）' },
  { catalogId: 'minimax', title: 'MiniMax（国际）', description: 'MiniMax 系列模型（Anthropic 兼容）' },
  { catalogId: 'alibaba-cn', title: '通义千问（国内）', description: '阿里云百炼 DashScope' },
  { catalogId: 'alibaba', title: '通义千问（国际）', description: 'Alibaba DashScope 国际版' },
  { catalogId: 'siliconflow-cn', title: 'SiliconFlow（国内）', description: '硅基流动模型广场' },
  { catalogId: 'openrouter', title: 'OpenRouter', description: '多模型聚合服务' },
  { catalogId: 'longcat', title: 'LongCat', description: 'LongCat 系列模型' },
  { catalogId: 'kimi-code-plan-cn', title: 'Kimi For Coding', description: 'Kimi 编程套餐' },
  { catalogId: 'volcengine', title: '火山方舟', description: '火山引擎 Ark 模型服务' },
  { catalogId: 'stepfun', title: '阶跃星辰', description: 'StepFun 系列模型' },
]
