<div align="center">

# DeepSeek Re for HarmonyOS

DeepSeek App Replica 的 HarmonyOS（OpenHarmony）适配版 —— 尽可能复刻 DeepSeek 官方手机端交互与视觉体验的客户端

[![Release](https://img.shields.io/github/v/release/forwardz666/deepseek-app-replica-ohos?style=flat-square&color=2563eb&label=Release)](https://github.com/forwardz666/deepseek-app-replica-ohos/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-HarmonyOS%20%2F%20OpenHarmony-0b57d4?style=flat-square)](https://github.com/forwardz666/deepseek-app-replica-ohos)
[![License](https://img.shields.io/badge/License-GPL%20v3-blue?style=flat-square)](LICENSE)

<br />

[**📥 前往 Releases 下载 HAP 安装包**](https://github.com/forwardz666/deepseek-app-replica-ohos/releases/latest) · [**反馈问题**](https://github.com/forwardz666/deepseek-app-replica-ohos/issues)

</div>

## 项目简介

本仓库是 [DeepSeek App Replica（Android）](https://github.com/LiJiaHua1024/deepseek-app-replica) 的 **HarmonyOS / OpenHarmony 适配版本**，尽可能保留原版的交互与视觉体验。

与官方客户端一样未接入官方账号体系，改为直接使用你自己的 DeepSeek 开放平台 API Key（按量计费，Pay-as-you-go），只要账户额度充裕即可自由使用；所有会话数据均保存在设备本地。

> 本项目是一个独立的移植工程：**ArkUI 原生容器 + ArkWeb WebView** 承载上游的 React Web 交互层，通过 JS 桥把系统能力（API Key 存储、历史导入导出、外链打开等）暴露给 Web 层。所有前端构建产物已随仓库提交，克隆后无需 Node 环境即可直接构建 HAP。

## 与 Android 原版的差异

| 功能 | Android 原版 | HarmonyOS 版 |
|---|---|---|
| 对话、流式回复、深度思考、联网搜索 | ✅ | ✅（Web 层直连 DeepSeek API） |
| Markdown / KaTeX 公式 / Mermaid 图表 / 代码高亮 | ✅ | ✅ |
| 历史会话管理、搜索 | ✅ | ✅ |
| 导入 Android 版导出的数据备份（ZIP） | — | ✅ |
| 导出全部历史对话（进度显示，保存到 `Download/DeepSeek Re/`） | ✅（SAF 选目录） | ✅（公共下载目录，首次启动申请授权） |
| 外观主题（浅色 / 深色 / 跟随系统） | ✅ | ✅（含系统深浅色自动跟随） |
| 中 / 英多语言 | ✅ | ✅ |
| 服务协议、帮助与反馈等外链 | 应用内浏览器 | 系统浏览器打开 |
| 语音对讲（麦克风录音） | ✅ | ✅（官方 API：AudioCapturer 录音编码 WAV 后调 `POST /v1/tools/asr`；本地免费：系统识别引擎直接采集麦克风做实时识别，音频不出设备、不消耗额度） |
| 朗读回复 | ✅ | ✅（海星 / 暗潮两种官方 API 音色，另可切换系统本地 TTS：免费、离线、不消耗额度） |
| 相册选图发送（多模态输入） | ✅（应用内最近照片网格 + 相册） | 部分可用（手机/平板：图片按钮一步直达系统图库，文件按钮走文件管理器；PC 全部走系统文件选择器；应用内最近照片网格未适配） |
| 保存图片到本地 | ✅（系统图库） | ✅（三级通道存入系统相册：系统保存页 → 相册确认框 → 免弹窗直写；仅 2in1 在全部不可用时退到下载目录） |
| 账户余额与用量统计 | — | ✅（余额走官方 `GET /user/balance`；用量统计覆盖 DeepSeek 与第三方 API，可按模型 / 供应商看 token、缓存命中率、活跃日历与最近请求） |
| 外部 API 聊天 | — | ✅（通用 OpenAI Chat / Responses / Anthropic 兼容配置；可从内置服务商列表、api.json 或手动添加服务商与模型） |
| 返回键 / 侧滑手势状态机 | ✅（含预测性返回动画） | ✅（返回键与侧滑按 Web 协议逐层关闭；预测性返回动画未适配） |

> 当前在 **手机 / 平板 / PC（2in1）设备（OpenHarmony API 26）** 上验证，其他设备形态未逐一测试。

## 更新记录

### v1.0.75

- **设置界面重新整理**：设置首页改成「账户」「模型与用量」「显示与语音」「数据」「关于」五组，界面统一成一套样式；标题和标签完整显示，右侧取值太长会滚动显示。
- **服务商与模型改版**：服务商单独一页设置，详情页也能直接保存；长按列表里的服务商即可删除（会先确认）。
- **添加服务商更方便**：可以从内置的服务商列表里选（自动带出接口地址和模型，列表可刷新）、粘贴 api.json 地址，或手动填写。
- **用量统计重做**：第三方 API 的用量也会统计（服务商没回报用量的按字数估算并标注）；按模型会带上服务商名，趋势图按模型分色，删掉的服务商或模型会标「已删除」；不再显示估算费用。
- **侧边栏历史列表换用可拖动的滚动条**：更方便拖着快速滑动。

### v1.0.74

- **支持 OpenCode Go 套餐**：修复接入 opencode.ai 时提示缺少 `x-opencode-session` 的问题。每个对话会带稳定的会话标识，并附带自己的客户端 User-Agent，用于服务端路由和缓存；接口地址只填到 `/v1` 时也会按协议自动补全路径。
- **其它未变**：界面、对话、流式输出与 1.0.73 保持一致；此版本只补充了 OpenCode Go 需要的请求头。

### v1.0.73

- **第三方模型正文不再重复**：部分接口同时返回流式正文和完整结果时，不再把回答显示两遍。
- **关闭联网搜索也能正常回复**：LongCat 等 Responses 接口关掉搜索后不再被误判为「流中断」。
- **设置里删除立即生效**：删除外部服务商或模型不用再记得点「保存全部」。
- **开发者诊断移到「账户 → 数据管理」下面**：地址去掉参数、密钥字段已脱敏，刷新次数会实时更新。
- **修复退出后的资源占用**：录音中退出页面会关闭麦克风；导出或保存中断后不再占用文件。
- **其它稳定性修复**：不再跨服务商使用 API Key；超大或异常 ZIP 导入会提示「文件过大」；操作进行中按返回键不再无响应；验证 API Key 时关闭设置页会取消请求。

### v1.0.72

- **外部模型流式输出对齐内置 DeepSeek**：思考与正文改为逐帧下发，与内置 DeepSeek 走同一套渲染路径。此前第三方模型的正文会等整轮回答结束后一次性出现，看起来像「一口气输出」。
- **修复思考内容混入正文**：`reasoning` / `reasoning_text` 等思考类内容块不再被当作正文显示，思考与正文各自独立成块、按顺序流式输出。
- **修复思考内容不显示**：补齐 Responses 协议下 `output_item.done`、`response.completed` 中 message 与思考项的解析，部分网关只在这些帧给出完整内容。
- **修复思考文字颜色**：流式阶段与结束后都保持思考区原有的灰色样式，不再退化为正文黑色。
- **修复流式卡顿**：流式渲染节流改为固定下限（50ms）并始终提交最新内容，不再按渲染耗时放大间隔，也不丢失等待期间到达的文本。
- **修复正文 Markdown 符号外露**：流式阶段与结束后统一使用 Markdown 渲染，不再出现 `**`、`##` 等未解析标记。
- **修复思考/正文块断裂**：多轮工具调用共享同一条内容块序列，块序号连续递增，不再出现思考被正文覆盖或重复输出。
- **Anthropic Messages 补齐 `read_url`**：工具调用过滤此前只认 `web_search`，导致 `read_url` 执行结果被丢弃、模型收不到网页正文。
- **Chat Completions 正文解析补全**：支持 `choices[].message` 与 `delta.text` 形态的正文，覆盖部分网关在末帧一次性给出完整消息的写法。
- **`max_tokens` 字段兼容**：Chat Completions 同时发送 `max_tokens` 与 `max_completion_tokens`，兼容只认其中一种的网关。
- **端点推导修正**：支持只填 base URL（如 OpenRouter），并保留 URL 上的 query 参数——此前会被清空，导致把鉴权放在 query 的网关返回 401。
- **上下文超长识别扩展**：补充中文文案（如「上下文长度超过最大限制」）与 413 状态码，命中后按既有逻辑自动压缩历史，而不是一直报错。
- **错误提示更准确**：第三方接口返回 401 / 429 / 400 时显示真实 HTTP 状态，不再统一显示「网络异常」。
- **新增开发者诊断面板**：设置 → 开发者诊断，显示最近几次第三方请求的接口格式、每轮原始数据帧与投递节奏，便于排查服务商兼容问题；数据仅保存在本机内存，不写盘、不上传、不记录 API Key。

### v1.0.71

- **修复 read_url 抓取失败**：网页读取改为优先调用 DeepSeek Fetch API `POST /v1/tools/fetch`，使用服务端抓取和 Markdown 正文；原生 HTTP/fetch 只作为回退。这样与 DeepSeek 网页端/联网工具的抓取后端一致，不再由 ArkWeb 的 CORS 或 JS 渲染问题直接导致失败。
- **工具轮数与 DeepSeek 对齐**：DeepSeek 文档说明深度思考搜索最多约 20 次工具调用。外部模型运行时从“3 轮 / 8 次搜索”调整为：最多约 20 次工具调用、单轮最多 10 个、每个回答最多读取 10 个网页。
- **错误提示修复**：达到上限时不再显示英文 `Too many web search rounds`，改为明确的中文/英文工具调用上限提示。
- **搜索 query/URL 去重继续保留**：重复搜索词或重复网页不重复消耗工具调用预算。
- **read_url 安全边界保留**：DeepSeek Fetch API 与本地回退都只接受公网 HTTP/HTTPS，并拒绝本机/内网地址。
- **注意**：DeepSeek 的“约 20 次”是单次服务端请求内部的工具调用预算；外部模型需要多轮客户端请求，因此这里做等价映射，并不保证与每个模型的实际行为完全一致。

### v1.0.70

- **新增 read_url 工具**：外部模型可以在 web_search 之后读取具体公网网页正文，再把正文作为工具结果回填模型。
- **网页正文抽取**：应用内解析 HTML，移除脚本、样式、导航等无关内容，限制正文长度后交给模型。
- **原生网页读取**：Harmony 使用原生 HTTP 获取公网页面，绕开 WebView CORS；桌面环境使用 fetch 回退。
- **安全限制**：只允许公网 HTTP/HTTPS，拒绝 localhost、内网和物理地址；单次最多读取 4 个网页，响应体限制 2 MB。
- **搜索运行时完整化**：三类外部工具协议都同时支持 web_search 和 read_url，继续沿用搜索轮次、query 去重、结果来源和历史归档。
- **历史归档降级兼容**：客户端 read_url 没有 DeepSeek 加密签名时，归档为普通打开页面步骤，保留 URL、标题和摘要。
- **服务商工具测试**：服务商设置增加“测试工具调用”，用一次极短的模型请求确认是否会发起标准 web_search；不会实际执行搜索。
- **版本规划完成**：v1.0.67→v1.0.70 的外部模型联网工具目标全部实现；DB schema 仍为 13。

### v1.0.69

- **新增 Anthropic Messages 客户端工具调用**：支持 `tool_use`、`input_json_delta`、`tool_result`，支持分片参数聚合和多轮工具循环。
- **扩展外部服务商工具协议**：现在支持 `OpenAI Responses`、`OpenAI Chat Completions` 和 `Anthropic Messages`；协议必须与接口格式匹配。
- **统一工具运行时**：三种协议共用 `web_search`、DeepSeek Search API、搜索轮次限制、query 去重、搜索步骤/来源归档和“该模型不支持联网搜索”能力限制。
- **稳定性处理**：工具错误、参数损坏、重复 query、单轮调用超限、轮次超限均走统一错误处理，不把原始工具标记写入正文。
- **仍未实现 read_url**：按照新版本规划，网页阅读功能定为 v1.0.70。

### v1.0.68

- **新增 OpenAI Chat Completions 工具调用**：支持 `tools`、`delta.tool_calls`、`finish_reason: tool_calls`、assistant `tool_calls` 和 `role: tool` 结果回填。
- **工具协议选择扩展**：外部服务商可以选择 `OpenAI Responses` 或 `OpenAI Chat Completions`；只有协议与接口格式匹配时搜索开关才启用。
- **工具参数聚合**：Chat Completions 的工具名和 JSON 参数按 SSE `tool_calls.index` 聚合，支持分片到达。
- **未支持模型继续禁用搜索**：格式和工具协议不匹配的服务商显示“该模型不支持联网搜索”。
- **保持搜索运行时边界**：统一使用 DeepSeek Search API；最多 3 轮、每轮 4 个调用、总计 8 次搜索；搜索结果进入现有历史和归档结构。
- **未实现 read_url**：留到 v1.1.0；未实现自动工具探测按钮，当前由服务商配置手动选择协议。

### v1.0.67

- **新增 Provider 无关的客户端工具运行时**：外部模型可以通过标准工具协议调用 App 的 `web_search`，App 执行 DeepSeek Search API 并把结果回填模型后继续生成。
- **LongCat 切换 Responses API**：LongCat 的 Chat Completions 文档没有工具调用参数，Responses API 支持 `tools`、`parallel_tool_calls` 和 `function_call_output`，因此 LongCat 预设迁移到 `/openai/v1/responses`。
- **搜索开关按能力启用**：只有声明了 `openai-responses` 工具协议的服务商可以开启联网搜索；其他模型显示“该模型不支持联网搜索”并禁用开关。
- **搜索循环限制**：最多 3 轮工具调用、每轮最多 4 次调用、总计最多 8 次搜索，重复 query 自动复用。
- **工具历史和归档**：客户端搜索步骤及来源转换成现有搜索工具块，随聊天历史和导出归档保存；不保存原始 provider 工具 JSON。
- **保持安全边界**：未实现 `read_url`；外部搜索仍使用 DeepSeek API Key；Native Bridge、Provider 路由和 DB schema v13 不变。
- **旧版 LongCat 迁移**：仅当服务商名称、Chat Completions Endpoint 和 format 都匹配旧 LongCat 预设时，自动切换到 Responses API；自定义 Endpoint 不强制修改。

### v1.0.66

- **同步 chat-demo v0.1.4 导入能力**：历史导入进度独立于设置面板生命周期，关闭设置后重新打开仍能看到进度和结果。
- **导入进度界面**：数据管理页显示导入状态、进度条和当前结果；导入期间禁用导出和删除操作。
- **图片附件随会话导入**：支持按会话声明的附件路径处理，兼容图片条目与不同会话交错出现的归档。
- **旧浏览器兼容**：替换 `toSorted`/`toReversed` 等高版本数组 API，并为附件/导入关键路径补充 AbortSignal 兼容工具。
- **主界面应用名修正**：主页面名称从 `DS Replica` 改为 `DeepSeek Re`。
- **账户页面整理**：`账户与用量` 调整为 `账户与资源`；移除底部单独的 `DS Replica` 文本，改为与其他设置项一致的行式 `账户数据 / 仅保存在本机`。
- **保留边界**：Native Bridge、Provider/Model 路由、设置 UI 和 DB schema v13 不变。

### v1.0.65

- **同步 chat-demo v0.1.3 图片能力**：上传图片统一限制长边不超过 4096 像素，超出时等比缩小后上传，避免超大图片导致聊天请求失败。
- **历史图片自动检查与补传**：旧记录复用 file_id 前先检查本地原件尺寸；超限图片会清除旧 ID 并重新上传缩放副本。
- **新增图片尺寸检查标记**：已确认符合限制的旧图片会记录 `imageSizeChecked`，避免每次发送重复解码检查。
- **保留 PDF 内嵌查看器**：v1.0.64 的 PDF 返回修复继续保留。
- **保持所有既有边界**：Native Bridge、Provider/Model 路由、设置 UI、DB schema v13 不变。

### v1.0.64

- **修复 PDF 打开后无法返回**：PDF 现在使用应用内查看器，顶部提供关闭按钮；系统返回键/Escape 也会关闭查看器并回到原聊天界面。
- **保持聊天界面上下文**：不再通过新页面打开 PDF，避免 ArkWeb 进入 PDF 页面后没有返回入口。
- **附件打开行为保持**：图片预览、SVG 预览、其他文件下载逻辑不变。
- **版本安排**：本版本是 v1.0.63 的 PDF 回退修复；chat-demo v0.1.3 图片缩放移植顺延到 v1.0.65。

### v1.0.63

- **同步 chat-demo v0.1.2 核心能力**：附件可直接打开；图片和 PDF 使用预览/新标签行为，SVG 与其他文件下载原件。
- **附件类型识别统一**：按扩展名识别可预览附件，覆盖常见图片、PDF、SVG 等格式。
- **链接安全**：来自服务端和历史归档的链接只允许 HTTP/HTTPS，避免非安全协议进入 href 或 window.open。
- **保持本项目边界**：Native Bridge、Provider/Model 路由、设置 UI 和 DB v13 均不替换；后续继续按 v0.1.3、v0.1.4 分批移植。

### v1.0.62

- **语言、外观、朗读音色、语音识别统一为设置子页面**：不再使用独立选择弹窗或语音面板，统一为账号管理页的分组卡片、行式选项和勾选状态。
- **选项名称与内容统一审计**：
  - 「账号管理」调整为「账户与用量」
  - 「个性化」调整为「对话显示」
  - 「服务协议」调整为「协议与权限」
  - 「开放平台」调整为「DeepSeek 开放平台」
  - 「开放平台帮助」调整为「DeepSeek API 文档」
  - 「退出登录」调整为「清除 API Key」，并移动到账户页的 API 与模型相关分组中
- **增加选项说明**：语言、外观、朗读音色、语音识别选项在行内显示当前选择与简短说明。
- **统一勾选样式**：所有单选型设置使用同一套圆形勾选标记。

### v1.0.61

- **统一全部设置子页面格式**：账号、数据、导出、字体、个性化、用量、API 与模型、协议页面统一使用账号管理页的分组卡片、标题和行式布局。
- **字体大小页重构**：字体预览、跟随系统和滑块移入统一的分组卡片，不再使用独立的底部面板。
- **数据管理页重组**：导入/导出统一放入「历史记录」分组，删除操作放入「危险操作」分组，隐私说明移动到页面底部。
- **移除头像和用户名设置**：账号管理页和桌面设置弹窗中不再显示头像选择、用户名编辑等个人资料设置。
- **分组标题统一**：各页面使用一致的小标题、卡片圆角、行高、分隔线和底部说明排版。

### v1.0.60

- **DeepSeek 测试连接返回候选模型**：DeepSeek 服务商测试 `/models` 成功后，会像外部服务商一样显示可点击添加的模型列表。
- **DeepSeek 候选模型可一键添加**：点击候选模型即可加入 DeepSeek 自定义模型列表；已存在的内置或自定义模型会标记为已添加。
- **统一测试状态与候选列表**：DeepSeek 和外部服务商复用同一套测试状态、候选模型展示和添加交互。
- **DeepSeek 仅保留内置差异**：除了 Provider 内置不可删除、Endpoint/协议固定、内置模型不可删除外，其余服务商/模型操作保持同一格式。

### v1.0.59

- **DeepSeek 连接测试**：DeepSeek 服务商现在和外部服务商一样提供「测试连接」，使用当前输入或已保存的 DeepSeek API Key 请求 `/models`。
- **说明文字移到页面说明区**：`DeepSeek API Key 只用于 DeepSeek 服务` 的说明从 DeepSeek 展开表单中移到 API 与模型页顶部，不再打断服务商配置层级。
- **DeepSeek 继续统一格式**：Provider 字段、模型列表、测试/保存操作和外部服务商保持一致的布局；仅保留内置、不可删除和固定 Endpoint/协议。

### v1.0.58

- **侧边栏设置入口重构**：去掉齿轮图标后方突兀的灰色圆形底，齿轮改为普通图标；设置区域与上方历史记录之间增加分隔线，并重新平衡横线与上下文字的距离。
- **合并 API 设置入口**：账户页原来分开的 `DS API Key` 和 `外部 API` 合并为一个「API 与模型」入口，点击后在同一页面管理全部接口和模型。
- **统一 DeepSeek 与外部服务商 UI**：DeepSeek 作为内置服务商使用与其他服务商一致的可折叠服务商摘要和模型列表格式；保留不可删除的固定内置状态。
- **DeepSeek 不再特事特办**：DeepSeek Provider 与其他服务商使用相同的字段布局、可折叠模型行和添加模型入口；仅保留内置、不可删除、固定 Endpoint/协议和固定能力预设。
- **DeepSeek API Key 内聚到 DeepSeek 服务商**：在 DeepSeek 展开区域直接输入、验证和保存 DeepSeek Key，不再需要单独进入数据管理。
- **外部服务商保持原能力**：外部服务商仍支持添加、删除、测试连接、候选模型添加、模型折叠编辑和独立 API Key。
- **DeepSeek 支持添加自定义模型**：DeepSeek 内置 Provider 仍不可删除，内置 `deepseek-flash` 继续保留；可手动添加其他 DeepSeek API 模型，设置显示名称、thinking、图片能力并启用或删除。
- **服务商/模型分隔线距调整**：横线不再贴近下一行文字，服务商与模型行上下留白更均衡。

### v1.0.57

- **桌面/应用列表图标改为白底黑鲸鱼**：保留白色圆角底板，将蓝色鲸鱼图形改为纯黑色，与新的应用内图标语言一致。
- **应用显示名称改为 `DeepSeek Re`**：更新桌面标签、窗口标题、下载导出目录和相册保存提示中的对外名称。
- **保留包名不变**：`io.github.forwardz666.dsreplica` 未修改，versionCode 提升到 `1000057`，可覆盖安装旧版本并保留现有应用数据。
- **应用内图标继续跟随主题**：浅色模式黑鲸鱼，深色模式白鲸鱼；桌面图标固定白底黑鲸鱼。

### v1.0.56

- **应用内鲸鱼图标随主题变色**：浅色模式下内部鲸鱼图标为纯黑色，深色模式下为纯白色。
- **外部应用图标不变**：桌面/应用列表图标继续保留原来的蓝色鲸鱼，不随本次改动变化。
- **覆盖范围**：聊天欢迎页、初始 API Key 页面等应用内鲸鱼图标统一使用当前主题色。

### v1.0.55

- **修复模型切换按钮文字遮挡**：调整按钮高度、内边距和行高，修复 `g/y` 等下行字母被裁切的问题；服务商名称不再被过早省略，模型名称按需截断。
- **外部 API 设置重构为可折叠层级**：服务商列表使用设置页风格的行式布局，点击服务商展开/收起；DeepSeek 也使用同一层级展示。
- **模型列表可折叠**：每个模型先显示模型名、API 模型名和启用状态，点击后只展开当前模型的编辑项，避免整页长期展开。
- **统一信息层级**：服务商摘要、模型摘要、配置表单、新会话默认模型、保存区分别使用一致的标题、间距、分隔线和行式交互。
- **减少干扰**：DeepSeek 模型能力以简洁标签展示；外部服务商的测试连接、候选模型和删除操作集中到展开后的服务商区域。
- **保留 v1.0.54 原生模型选择器**：点击聊天区模型按钮仍打开 ArkUI 原生底部选择面板。

### v1.0.54

- **原生模型选择器**：点击单按钮时优先打开 ArkUI 原生底部选择面板，列出所有可用服务商/模型，支持任意数量（不再受 ActionMenu 六个按钮限制）。
- **分组显示与当前项标记**：每个选项上方显示服务商名称、下方显示模型名称，当前目标带勾选标记。
- **不使用 Web 浮层**：选择器完全由 ArkTS 原生渲染，避开 ArkWeb 动态 DOM 浮层的点击与命中测试问题。
- **循环切换保留为回退**：原生桥不可用或只有单个可用目标时，继续使用原来的循环切换逻辑。
- **返回键适配**：系统返回键优先关闭原生模型选择面板。
- **取消操作**：点击遮罩或“取消”关闭面板，不改变当前模型。
- **兼容多服务商与多模型**：选择器直接使用 v1.0.53 的完整目标列表，服务商和模型显示格式保持不变。

### v1.0.53

- **支持多个外部服务商**：外部 API 页面从单一服务商升级为服务商列表，每个服务商可独立配置名称、Endpoint、协议、API Key，并可拥有多个模型。
- **模型能力接入路由**：每个外部模型新增“支持图片输入”手动开关；图片附件会根据当前模型的视觉能力进行限制，不支持识图的模型不会收到图片。
- **DeepSeek 模型状态纳入统一目录**：DeepSeek Provider 固定存在且不可删除，模型支持启用/禁用；模型名称和能力由 App 预设维护，后续 DeepSeek Pro 可通过 App 更新加入。
- **循环与默认模型覆盖全部服务商**：单按钮会在 DeepSeek 模型和所有已启用外部模型之间循环；默认模型选择也覆盖全部已启用目标。
- **Provider 级 API Key 隔离**：原生 SSE 代理按 `providerId` 读取对应服务商的 API Key，多个服务商不会串用密钥。
- **空外部配置可持久化**：删除全部外部服务商后，DeepSeek 模型的启用/禁用状态仍会保留。
- **多服务商历史身份**：消息与历史 ZIP 继续保存 Provider / Model 身份快照，不同服务商的同名模型可区分。
- **后续**：DeepSeek Pro 等新模型继续通过 App 预设更新；更多模型能力项再按需接入。

### v1.0.52

- **同一外部服务商支持多个模型**：外部 API 设置从“一个服务商 + 一个模型”升级为“服务商级配置 + 模型列表”。
- **模型增删改与启用/禁用**：每个模型可独立设置 API 模型名称、对外显示名称、是否启用和是否支持 thinking。
- **模型自动去重与稳定 ID**：同一服务商下 API 模型名称不能重复；新模型自动生成稳定 ID，后续改名不会破坏已有会话引用。
- **测试连接返回候选模型**：测试 `/models` 后可直接点击添加候选模型，无需手工抄写名称。
- **单按钮循环全部启用模型**：按钮会在 DeepSeek 内置模型和外部服务商所有已启用模型之间循环，显示格式仍为 `服务商名称 模型显示名称`。
- **默认模型选择覆盖全部模型**：固定默认和最后使用策略现在可以选择外部服务商的任意启用模型。
- **旧 v1.0.51 配置自动兼容**：已有单模型目录无需迁移操作，会直接作为模型列表的第一项加载。
- **修复 LongCat 鉴权错误**：原生 SSE 代理现在从新的 Provider 目录中按 `providerId` 读取服务商级 API Key，修复 LongCat 全模型报 `must start with Bearer` 的问题。
- **本轮范围**：界面仍只管理一个外部服务商；多个外部服务商的完整管理放到 v1.0.53。

### v1.0.51

- **统一 Provider + Model 身份**：外部接口不再只有“一个模型”。稳定身份使用 `providerId + modelId`，切换按钮展示格式统一为 `服务商名称 模型显示名称`，例如 `DeepSeek deepseek-flash`、`LongCat LongCat-2.5`。
- **单按钮循环切换**：输入框上方原来的 DeepSeek / LongCat 两个按钮合并为一个始终存在的按钮。点击切换到下一个可用目标，不创建 Web 浮层或动态列表，避免 ArkWeb 事件传递问题。
- **DeepSeek 固定内置**：DeepSeek 始终存在，不需要也不能删除；后续 DeepSeek Pro 等模型通过 App 内置预设扩展。
- **服务商与模型分层**：外部配置明确区分服务商名称、接口地址、协议、API Key 和 API 模型名称；服务商级配置由该服务商下所有模型共用。
- **模型显示名称**：新增可自定义的对外显示名称，留空时默认使用 API 模型名称。API 请求仍严格使用用户填写的 API 模型名称。
- **旧配置自动迁移**：v1.0.50 及更早的单模型外部配置会迁移成一个外部服务商 + 一个模型，不丢失现有 LongCat 配置。
- **新会话默认目标**：设置中支持“继承最后使用的模型”或“固定指定模型”；固定目标不可用时回落到 `DeepSeek deepseek-flash`。
- **兼容旧会话**：旧消息保留服务商/模型显示快照；当前模型被删除或禁用时，后续消息回落到 DeepSeek Flash，历史消息不被改写。
- **本轮范围**：v1.0.51 的界面先提供一个外部服务商 + 一个模型；同服务商的完整多模型管理放到 v1.0.52。

### v1.0.50

- **LongCat 支持读取 PDF（第一版仅文字型 PDF）**：PDF 只在用户点击发送后处理，App 先用 `pdf-lib` 在本地校验文件签名、是否加密、页数和大小；校验失败不会调用任何远程 API。
- **使用 DeepSeek 文档解析而非 OCR**：校验通过后按 PDF 附件上传 DeepSeek Files API，`purpose=text_recognition`，解析成功后保存 `file_id`。
- **增加文档证据提取步骤**：由于 LongCat 不能直接读取 DeepSeek 的 `file_id`，使用 `deepseek-flash` 从已解析文档中提取与当前问题相关的原文、表格和页码，再交给 LongCat 生成最终回答。
- **PDF 缓存**：同一 PDF 的 DeepSeek `file_id` 写回附件，后续追问复用解析结果，避免重复支付文档解析页数费；DeepSeek 文件按 7 天有效期上传。
- **其他格式不变**：DOCX / PPTX / XLSX 继续本地提取文字；图片继续使用 LongCat 视觉输入；仅 PDF 进入 DeepSeek 文档解析流程。
- **限制**：PDF 最大 100 MB、最多 300 页；本地加密或损坏文件直接拒绝；第一版只处理以文字为主的 PDF，复杂图表/扫描版式的视觉还原留待后续。
- **费用**：文档解析按成功页数计费（每 1,000 页 1.5 元），另加 DeepSeek 证据提取的 token 费用和 LongCat 最终回答的 token 费用。

### v1.0.48

- **LongCat 接入 DeepSeek 联网搜索**：外部 API 下开启搜索后，App 调用 DeepSeek Search API（`POST /v1/tools/search`），取前 5 条结果注入 LongCat 本轮系统上下文，再由 LongCat 流式回答。搜索词和结果会经过 DeepSeek，需要 DeepSeek API Key。
- **搜索来源展示**：回答结束后显示网页数量与前 4 个站点图标，点击复用搜索结果面板查看标题、摘要和链接。
- **搜索状态与错误**：搜索期间显示“搜索中…”，搜索无结果或失败时明确停止本轮并显示原因，不静默降级。
- **费用**：DeepSeek Search API 按成功请求计费，每 1,000 次 5 元；失败、无结果不计费。LongCat 对话费用仍由 LongCat 账户承担。
- 本版采用固定预搜索方案；LongCat 自主决定搜索词与多轮工具调用的方案 B 预留到 v1.0.49 评估。

### v1.0.47

- **修复 LongCat 外部接口非流式输出**：原生 SSE 转发不再等待 `requestInStream` 的 Promise 或完整 `dataEnd` 才发送 headers。现在 `headersReceive`、第一块 `dataReceive` 或请求状态任一先到就立即放行；后续 chunk 逐块送往 Web，恢复逐字显示。
- **修复思考过程不显示**：在流式恢复的基础上补充 `reasoning_content` / `reasoning` / `thinking` 以及对象包裹形式的思考增量解析。LongCat 开启 `thinking` 后应能在回答生成期间显示思考内容。
- **明确联网限制**：LongCat 官方网页版有联网搜索，但公开 API 目前没有内置 `web_search`；本版不会用 DeepSeek 联网冒充 LongCat 联网。外部接口下搜索按钮保持不可用，点击会明确说明原因。
- 本版只处理流式输出与思考展示，联网搜索仍留到 v1.0.48 讨论后再做。

### v1.0.46

- **通用外部 API 聊天**：设置 → 账户 → 外部 API 可配置名称、完整接口地址、协议格式、模型名、API Key 和是否支持 `thinking`。LongCat 2.5 只是预填模板，不写死服务商。
- **内置 LongCat 2.5 模板**：`https://api.longcat.chat/openai/v1/chat/completions`，模型 `LongCat-2.5`，支持流式输出与深度思考参数。
- **原生 SSE 转发**：补齐 `beginChatRequest` / `cancelChatRequest` 的鸿蒙实现，外部请求不再受 `file://` CORS 限制；新增 `testExternalApi`，通过 `GET /models` 做连接测试。
- **可靠切换**：输入框上方使用始终渲染的 DeepSeek / 外部 API 两个固定按钮；会话记录自己的 `providerId`，新会话跟随上次选择，回答底部显示外部模型名。
- **能力边界**：外部接口第一版只承担聊天；智能搜索自动置灰。DeepSeek 继续负责联网、语音、文档和余额。没有 DeepSeek Key 时也可以只用外部接口聊天。
- **已知限制**：OpenAI Responses 与 Anthropic Messages 配置入口已保留，但第一版只在 OpenAI Chat Completions（LongCat 2.5）上做端到端目标验证。

### v1.0.45

- **启动画面与桌面图标分开处理**：之前把两者当成同一张图，反复在「白底突兀」与「桌面无底色」之间摇摆。现在按各自场景区分：
  - `start_icon.png` —— **透明底**，素材只有蓝鲸；底色由系统窗口背景提供（浅色 `#FFFFFF` / 深色 `#151517`），深色模式不再出现白色圆块。
  - `icon.png` —— **白底圆角**（22% 圆角半径），作为桌面/应用列表图标；白底保证在任意壁纸上都能看清，圆角与系统图标风格一致。

### v1.0.44

- **修复深色模式下启动页出现白色圆底**：图标之前自带白色圆形背景，而深色模式的启动窗口背景是 `#151517`，中间那块白圆非常突兀。现在图标改为**透明背景**，只保留蓝色鲸鱼，底色完全交给系统窗口背景（浅色 `#FFFFFF` / 深色 `#151517`），两种模式都自然融合。桌面图标同样使用透明版本。
- 蓝鲸在深色底（4.21:1）与白底（4.33:1）上的对比度接近，透明方案在两端都清晰可辨。

### v1.0.43

- **图标配色与比例按官方样式修正**：改为**蓝色鲸鱼 + 白色背景**（此前是白鲸配蓝底，反了）。图形宽度占画布 81.5%、水平垂直居中，与官方 App 图标实测一致（原为 66%，偏小）。「深色模式下另有深蓝底」的设计一并取消，保持单一白底。

### v1.0.42

- **替换应用图标为 DeepSeek 官方鲸鱼标志**：取自 deepseek-ai 官方仓库 `DeepSeek-V2/figures/logo.svg`（MIT 协议），从原图的横版组合标志中提取纯鲸鱼路径，矢量重绘为 1024×1024 正方形图标——品牌蓝 `#4D6BFE` 满幅背景、白色鲸鱼居中占 66%，四周留足安全边距以适配系统圆角与圆形裁切。`start_icon` 另出圆形版，避免启动页二次裁切露出直角。
- 说明：本工程使用的 OpenHarmony 26.0.0 SDK 的打包工具不支持 `layered_image.json`（分层图标，`app_packing_tool` 会报 `failed to init parameter map`），因此采用单张自适应图标方案——这也是鸿蒙对单图标的标准做法，圆角由系统统一施加。

### v1.0.41

- **彻底作废历史「高级设置」配置（含模型名）**：v1.0.40 只清了 `endpoint` 却保留了 `model`，于是请求仍带着第三方模型名 `LongCat-2.5`，被 DeepSeek 官方拒绝（`The supported API model names are…`）。现在 `readChatConfig` 每次读取都校验：只要 endpoint 非空、或 model 不是 `deepseek` 前缀，就整体回落到官方默认，并把干净值同时写回 localStorage 与原生 preferences。

### v1.0.40

- **修复「深度思考 / 智能搜索」开关消失**：这两个开关原本包在 `customEndpoint ? null :` 里——配了自定义端点就整组隐藏。而高级设置已在 v1.0.39 移除，用户无法查看或清除历史遗留的端点值，开关于是永久消失且无从恢复。现在开关**始终显示**，且开/关完全由用户控制，不再被端点配置静默覆盖（`createReply` 里同样的压制一并去掉）。
- **一次性清理遗留端点**：启动时若读到非空 endpoint，回落到官方默认并写入 `replica:chat-config-reset-v1` 标记，只执行一次。避免"看不见的配置"继续产生副作用。

### v1.0.39

- **移除「高级设置」**：该页只用于配置模型名 / 端点 / 协议格式，属于小众场景（默认全部走官方端点即可），入口分别位于账户页与 API Key 界面，两处一并移除，组件与相关文案（14 个键 × 2 语言）同步删除。
- **修复「设置」按钮退出后仍保持高亮**：侧栏底部按钮用 `@media (hover: hover) { &:hover }` 做悬停底色，而该媒体查询在本 WebView 中恒为真，触摸后 hover 状态在松手、甚至关闭设置页之后仍然粘着，看起来像一直处于选中态。现在移除悬停底色，改用 `:active` 提供按下瞬间的反馈，并清除 `-webkit-tap-highlight-color`。

### v1.0.38

- **按需求移除多接口/模型切换功能，回归单一 DeepSeek**：v1.0.25～v1.0.37 引入的 Provider/Model 体系（接口管理页、模型胶囊、多服务商切换）整体移除，Web 源码从 v1.0.24 备份恢复。多接口源码完整保留在 `_backup-v1.0.37-20261123-201619/`，需要时按其中 MANIFEST.json 的步骤还原。
- 保留期间验证过的独立改进：新装用户 TTS/语音识别默认本地离线（免费、不出网）；选 API 音色/官方识别但未配 Key 时给出明确提示；余额查询不再被自定义端点阻挡。
- （v1.0.39 起高级设置已按需求移除）
- 期间修过的底层问题随本版一并生效：ArkWeb 未注册 `onAlert/onConfirm/onPrompt` 导致的 JS 阻塞已在原生侧兜底（v1.0.27）；抽屉手势不再吞掉普通点击（v1.0.28）。

### 已知问题备忘

本 WebView 中「点击后出现的界面」事件传递不可靠（浮层列表、原生 select 的 change 均无法送达，连续 9 版复现）。涉及此类交互的功能（如将来的列表式选择器）建议走原生桥接（ETS `bindMenu`/`ActionSheet`）实现。

### v1.0.37

- **模型切换改为「点胶囊循环切换」**：经过九轮验证，本 WebView 中一切「点击后出现的界面」（浮层列表、原生下拉的 change 事件）都收不到，而胶囊自身的 click 从第一版起始终有效。于是彻底放弃选择列表：点一下胶囊切到下一个模型（所有服务商的模型排成一个环），toast 显示新模型名；能力降级时在 toast 里附加说明。想指定某个模型仍可去「设置 → 接口管理」里「设为默认」。

### v1.0.36

- **select 的选择结果改用原生 `change` 监听接收**：原生下拉能展开、能选中（内核行为），但 React 的 `onChange` 收不到——与此前浮层列表项同样的合成事件问题。现在在 `useEffect` 里用 `addEventListener('change', ...)` 接收内核派发的 DOM 事件，彻底不经过 React 事件系统。

### v1.0.35

- **模型选择改用原生 `<select>`**：连续六种自制浮层方案（内嵌、portal、Modal、阈值、委托、原生捕获监听）都无法让列表项收到点击——同一弹层里胶囊和遮罩的事件都正常，唯独列表项失灵，判断是 WebView 对浮层内元素的命中测试问题。改为一个伪装成胶囊的原生 `<select>`：点击展开由内核渲染的系统选项列表，选择后 `onChange` 由内核派发，完全不经过自制浮层。
- 能力降级提示改为切换后 toast 说明，不再弹确认框。

### v1.0.34

- **模型条目改用原生捕获阶段监听**：React 合成事件在这个弹层内对列表项完全失效（同一弹层的胶囊、遮罩都正常，唯独条目无响应）。改为在 `document` 上用 `addEventListener(..., true)` 于捕获阶段接管，按 `data-provider-id` / `data-model-id` 识别目标，彻底不经过 React 事件系统。

### v1.0.33

- **模型列表改为事件委托**：弹层已能正常打开，但逐条按钮的 `click` 仍收不到。现在不再依赖每个条目自己的事件，而是把 `pointerup` 委托到遮罩层，用 `data-provider-id` / `data-model-id` 识别点击目标。只要事件能从 DOM 冒泡上来就能处理，规避了单个元素事件不派发的内核差异。

### v1.0.32

- **修复模型弹层「闪一下就消失」**：上一版用 `pointerup` 打开弹层，浏览器随后仍会合成一次 `click`，这一枪落在刚出现的遮罩上，把弹层立刻关掉（幽灵点击）。现在打开时记录时间戳，遮罩关闭在 400ms 内不生效；弹层改为自建 portal 结构，以便插入这层保护。

### v1.0.31

- **模型选择条目改为 `pointerup` + `click` 双绑并去重**：弹层能正常打开，但点条目无反应，说明 `click` 的合成在这个 WebView 里不可靠。现在按下抬起即触发（`pointerup`），`click` 作为兜底，300ms 内重复触发自动忽略。选择成功会立即弹出一条显示模型名的短提示，便于确认点击是否真正到达。

### v1.0.30

- **模型选择改用全应用统一的 `Modal` 组件**：之前自己画浮层，无论挂在输入框内还是 portal 到 body，都绕不开侧滑手势的干扰。现在直接复用 `base/Modal`——它是应用里唯一长期验证过的弹层（portal 到 body、`z-index: 1000`、遮罩用于关闭、自带返回键拦截），行为与设置页弹窗完全一致。

### v1.0.29

- **模型选择改为底部弹层，彻底脱离侧滑手势范围**：上一版只在手势层加了位移阈值，但手势一旦判定为拖拽就会 `setPointerCapture` 独占指针，内部按钮仍然收不到点击，反而更难点。现在面板通过 `createPortal` 挂到 `body`，不经过手势层；同时手势层不再抢指针捕获，并且只有抽屉进度变化超过 2% 才拦截事件，普通点击一律放行。

### v1.0.28

- **修复模型面板点选无效（第三次定位，终于找到根因）**：侧滑抽屉手势在**捕获阶段**处理 `pointerup`，只要横向位移超过 `touchSlop=8px` 就调用 `preventDefault()`。手指按在按钮上抬起时的自然抖动很容易超过这个值，于是普通点击被当成拖拽——按压高亮出现了、`click` 却被引擎取消，面板不关、模型不换，看起来就是「卡死」。现在改用整段手势的跨度判断，只有真正拖动（超过两倍阈值）才当手势，否则放行点击；模型胶囊与面板也标记 `data-drawer-gesture-ignore`，彻底退出该手势的判定范围。
- 面板选项去掉 `:hover` 样式、改用 `data-active`，并清除 `-webkit-tap-highlight-color`：此前移动端触摸后 hover 态粘住，会出现「两个条目同时变蓝」的假选中。

### v1.0.27

- **修复切换模型时整个界面卡死（真正的根因）**：ArkWeb 若未注册 `onConfirm` 回调，JS 的 `window.confirm` 会**永久阻塞渲染线程**——不报错、不放行、界面失去响应。切换模型时的「能力降级二次确认」正好用了它，所以点一下模型就卡住。现在两处都换成应用内确认框（`ConfirmDialog`），并在原生侧显式注册 `onAlert` / `onConfirm` / `onPrompt` 三个回调兜底，任何遗留的 `confirm()` 都会立即返回「取消」而不再挂起。

### v1.0.26

- **修复切换模型后卡住**：在欢迎页（尚未建立会话）点选模型此前什么都不做，因为切换只写会话级记录而新会话还没有 id。现在这种情况会改全局默认，下一条消息直接用新模型。
- **修复胶囊不刷新**：会话选择改由 store 承载，切换后立即重渲染，不再需要手动触发。
- **接口管理替代高级设置**：原先的高级设置（模型名 / 协议 / 端点 / Key）已完全被接口管理覆盖，入口移除；旧入口统一跳到接口管理。接口管理中新增协议格式勾选与各格式路径编辑，删除高级设置不会丢能力。
- **服务商模板扩充并可搜索**：内置 24 个服务商（国内 13 家、海外 10 家、自定义），改为可输入搜索的下拉对话框，支持中文名与别名（如输「豆包」命中火山方舟、输「claude」命中 Anthropic）。

### v1.0.25

- **多接口（Provider / Model）**：设置 → 账户 → 接口管理，可添加任意服务商（内置 LongCat、Moonshot、SiliconFlow、OpenRouter、智谱模板，也可自定义），一个服务商下挂多个模型。保存前会先验证端点与 Key，通过后自动拉取模型列表并探测能力（探测结果可手动改）。
- **对话时切换接口**：输入框上方新增模型胶囊，显示当前模型（如 `LongCat-2.5`）。选择按会话记忆，新会话跟随全局默认；在有历史会话中切到能力更弱的模型会二次确认。
- **能力按模型声明**：思考 / 联网 / 图片 / 文档四项能力挂在模型上。当前模型没勾的能力，输入框开关会置灰并说明原因，请求里也不会带对应参数。
- **每条回答标注模型**：消息底部显示该条用的接口与模型，切换接口后历史仍可追溯。
- **DeepSeek 回归本职**：DeepSeek 作为内置接口常驻、不可删除（可改名），即使没配 Key 也保留灰色占位。它继续负责联网、语音、文档解析；对话可以完全交给第三方。
- **DeepSeek Key 改为可选**：不填也能用第三方聊天。相应地，新装用户的 TTS 与语音识别**默认改成本地离线**（免费、不上传音频）；选了 API 音色或官方识别却没配 Key 时会明确提示，不会静默失败。
- **余额查询解绑**：余额属于 DeepSeek 账户，只要配了 Key 就能查，与对话走哪个接口无关。

### v1.0.24

- **修复用量统计全部显示 `NaN`**：记账时把协议字段（`input_tokens` / `cache_read_input_tokens` / `output_tokens`）显式映射成账本字段，此前字段名不匹配导致累加成 NaN；同时给读取账本加了数值清洗，历史脏数据自动归零。

### v1.0.23

- **账户余额**：设置 → 账户顶部显示余额总额，并拆分「赠金」与「充值」；点按可手动刷新，余额不足时给出提示。仅在使用官方端点时可用。
- **用量与费用统计**：设置 → 账户 → 用量与费用，按「今日 / 近 7 天 / 近 30 天」汇总对话与语音的 token 用量和费用，对话与语音分色展示，另附今日分时费用柱状图。
- **峰谷时段提示**：输入框下方常驻一行，显示当前处于高峰还是空闲时段及其倍率（高峰单价为空闲的 2 倍）；周末与中国法定节假日按空闲计。
- 说明：官方未提供用量/账单查询接口，用量统计只累计本机、本应用发起的调用，费用按官方公开价格估算，实际扣费以开放平台账单为准。

### v1.0.22

- **本地语音上线**：设置 → 语音新增「本地 TTS（免费）」与「语音识别 → 本地免费离线识别」。朗读与识别均调用系统 Core Speech Kit，音频不出设备、不消耗 API 额度；原有两种音色更名为「海星(API)」「暗潮(API)」。
- **本地朗读修复**：按引擎 `CompleteResponse.type` 区分「合成完成」与「播放完成」，长回复不再只读开头几个字。
- **深色模式修复**：长按非当前会话不再出现白底白字（按压态改用主题色变量）；启动图消失到首帧绘制之间不再闪白。
- 应用图标与启动图更新。

## 下载与安装

请前往 [GitHub Releases](https://github.com/forwardz666/deepseek-app-replica-ohos/releases) 页面获取最新发布的 HAP 文件。由于应用采用侧载方式分发（未上架应用市场），安装需要以下任一方式：

- **开发者模式 + hdc 安装（推荐）**：在设备的「设置 → 关于」中连点版本号开启开发者模式，随后：
  ```bash
  hdc install dsreplica-1.0.75-unsigned.hap
  ```
- **DevEco Studio 签名后安装**：使用 DevEco Studio 的「Build → Build App(s)/Hap(s)」或在工程中配置你自己的 `signingConfigs` 签名后安装。仓库内的 `build-profile.json5` 出于安全考虑未附带任何签名材料。

## 使用步骤

1. 安装并打开应用，进入「设置」。
2. 在 API 配置中填入你在 [DeepSeek 开放平台](https://platform.deepseek.com) 申请的 API Key。
   - 如需使用外部 API：设置 → 模型与用量 → 服务商与模型 →「+ 添加外部服务商」，可从目录 / 预设 / registry 导入或手动填写。
   - 没有 DeepSeek Key 时也可以只用外部 API；联网、文档和 DeepSeek API 语音会保持不可用。
3. 返回主页面即可开始对话；输入框上方可切换 DeepSeek / 外部 API。首次启动会申请「下载目录」权限（用于导出历史对话到 `Download/DeepSeek Re/`）。使用语音输入时系统会询问麦克风权限。
4. 如需迁移数据：在 Android 版中使用「导出所有历史对话」生成备份 ZIP，在本应用中导入即可。

## Web 层来源与许可

`web/` 目录中的客户端来自 **[@LiJiaHua1024/deepseek-app-replica](https://github.com/LiJiaHua1024/deepseek-app-replica)**（GPL-3.0），本仓库在其基础上做了 HarmonyOS 适配，主要改动：

- `src/app/android.ts` —— 对齐鸿蒙原生桥契约（`window.DeepSeekAndroid`，覆盖存储、导出、选择器、录音、系统语音与原生 HTTP 流）
- 语音输入 / 朗读接入 `@hms.ai.textToSpeech`、`@hms.ai.speechRecognizer`
- DeepSeek 保持为内置基础设施；新增通用外部 API 聊天配置，内置 LongCat 2.5 模板但不写死服务商
- 移动端交互修复（hover 粘滞、动态界面事件传递等）

本项目同样以 **GPL-3.0** 发布，与上游一致。上游原版面向 Android，其 `android/` 目录保留在 `web/android/` 中仅作参考。

---

## 技术架构

项目采用 ArkUI 原生容器承载 Web 交互内核的架构：

- **ArkUI 原生层**：基于 ArkTS 与 OpenHarmony SDK 26。`entry/src/main/ets/` 由主页面（`Index.ets`，承载 ArkWeb WebView）、JS 桥（`DeepSeekBridge.ets`）与服务层（`services/`）组成。封装系统能力：API Key 与配置的本地存储、历史对话导出（Base64 分块传输写入公共下载目录）、图片保存（三级通道写入系统相册）、麦克风录音、系统本地 TTS 与端侧语音识别、外链打开、权限申请等。
- **Web 交互层**：与上游 Android 版同源的 React 18 + TypeScript 构建产物（`entry/src/main/resources/resfile/web/`），包含 KaTeX、Mermaid 与 Prism.js 排版渲染，直接由 ArkWeb 从本地加载，无需网络。
- **通信协议**：Web 层通过 `window.DeepSeekAndroid` 桥对象调用原生方法，原生通过 `CustomEvent` 向 Web 层派发异步事件（导出进度、朗读状态、识别结果等）。系统语音能力在 OpenHarmony SDK 中没有 `@kit.CoreSpeechKit` 声明，原生层按其运行时模块名（`@hms.ai.textToSpeech` / `@hms.ai.speechRecognizer`）通过 `requireNapi` 直接加载；接入方式参考了 [Deepseek GO（HarmonyOS）](https://github.com/APXS114514/DeepSeekGo-Harmony)。

## 源码构建

### 环境要求

- DevEco Studio（或配置好的鸿蒙命令行环境：Node.js、Hvigor、OpenHarmony SDK 26）

### 构建步骤

```bash
# 1. 克隆代码
git clone https://github.com/forwardz666/deepseek-app-replica-ohos.git
cd deepseek-app-replica-ohos

# 2. 构建 Web 层（仅在改动前端时需要；产物替换到 resfile/web/）
cd web
pnpm install --frozen-lockfile
pnpm build                      # 输出到 web/dist
cd ..
rm -rf entry/src/main/resources/resfile/web
cp -r web/dist entry/src/main/resources/resfile/web

# 3. 构建 HAP（DevEco Studio 打开工程构建，或命令行）
hvigorw assembleHap --mode module -p product=default --no-daemon
```

第 2 步可跳过：仓库已包含 Web 层构建产物，只改原生壳时直接执行第 3 步。

构建输出：`entry/build/default/outputs/default/entry-default-unsigned.hap`（未配置签名时）。发布包按 `dsreplica-<versionName>-unsigned.hap` 命名，版本号取自 `AppScope/app.json5`。

> 命令行构建需让 `OHOS_BASE_SDK_HOME` 指向的目录下存在以 `compileSdkVersion`（如 `26.0.0`）命名的 SDK 子目录。若本机 SDK 目录名是版本号（如 `26.0.0.18_1`），可建一层链接再指向它：
>
> ```bash
> mkdir -p ~/ohos-sdk && ln -sfn /path/to/sdk/26.0.0.18_1 ~/ohos-sdk/26.0.0
> OHOS_BASE_SDK_HOME=~/ohos-sdk hvigorw assembleHap --mode module -p product=default --no-daemon
> ```
>
> 工程级 `build-profile.json5` 不要写 `runtimeOS` 字段：命令行 hvigor 的 schema 只接受 `HarmonyOS`，写了会让 OpenHarmony 构建在配置校验阶段直接失败。

> Web 层源码已随本仓库提供（`web/` 目录），无需再去上游拉取。上游原版面向 Android，其 `android/` 子目录在 `web/android/` 中仅作参考，不参与鸿蒙构建。
>
> **若用 webpack 代替 rspack 构建**（rspack 的 native binding 在部分 ARM 环境没有预编译包）：仓库提供 `web/webpack.config.mjs`，先安装构建依赖，再执行：
>
> ```bash
> cd web
> npm install --no-save --legacy-peer-deps webpack webpack-cli html-webpack-plugin copy-webpack-plugin style-loader css-loader esbuild-loader esbuild
> npx webpack --config webpack.config.mjs
> ```
>
> 注意让 `.ts` 走 `esbuild-loader` 的 `loader: 'ts'`、`.tsx` 走 `loader: 'tsx'`。两个都用 `tsx` 会把 `.ts` 里的 `<T>(x) => ...` 泛型箭头函数误判成 JSX 元素而报错。

## 项目结构

```text
├── AppScope/                        # 应用级配置（应用名、图标、bundleName）
├── entry/
│   └── src/main/
│       ├── ets/
│       │   ├── bridge/              # JS 桥：系统能力封装（存储、导出、图片、语音、权限）
│       │   ├── entryability/        # UIAbility 入口（首启权限申请、窗口底色）
│       │   ├── pages/               # 主页面（ArkWeb 容器）
│       │   └── services/            # 系统能力实现（存储、导出、图片保存、录音、系统语音）
│       ├── resources/
│       │   ├── base/                # 应用资源（图标、权限说明文案）
│       │   ├── dark/                # 深色模式资源覆盖
│       │   └── resfile/web/         # React Web 层构建产物（随仓库提交）
│       └── module.json5             # 模块配置与权限声明
├── web/                             # Web 层源码（TypeScript + React，源自上游 Android 版）
│   ├── src/                         # 界面、状态、请求、语音等全部前端代码
│   ├── android/                      # 上游 Android 工程，仅作参考，不参与鸿蒙构建
│   └── rspack.config.ts             # 默认构建配置
├── scripts/
│   ├── restore_binaries.py          # 从 base64 清单还原二进制资源
│   └── binary-assets.*.b64          # 图标与字体的 base64 清单
└── build-profile.json5              # 工程构建配置（未含签名材料）
```

## 免责声明

本项目仅供个人技术研究与跨平台移植学习交流使用，非 DeepSeek 官方发布版本。项目内所有商标、标识及版权均归其各自所有者所有。

## 开源协议与致谢

本项目采用 [GPL-3.0 许可证](LICENSE)。

本项目的 Web 交互层与整体设计源自 **[DeepSeek App Replica（Android）](https://github.com/LiJiaHua1024/deepseek-app-replica)**，感谢原作者 **LiJiaHua1024** 的高质量开源工作 —— 本仓库的鸿蒙适配正是建立在这一基础之上；部分基础代码源自 DeepSeek 官方开源的 [chat-demo](https://github.com/deepseek-ai/chat-demo)（MIT 许可证），依其条款保留原作者版权声明。

系统语音能力（本地 TTS 与端侧语音识别）的接入参考了 **[Deepseek GO（HarmonyOS）](https://github.com/APXS114514/DeepSeekGo-Harmony)**（MIT 许可证，作者 **APXS114514**）。本仓库在 Core Speech Kit 的引擎创建形态、朗读的 `playType` 播放模式、端侧识别由引擎直接采集麦克风而非写入音频文件等关键细节上，均得益于该项目的实现。如果只想找一个专注鸿蒙原生的 DeepSeek 客户端，推荐直接使用它。

对上述所有先行者与开源社区贡献者的成果表示敬意与感谢。
