<div align="center">

# DeepSeek Re for HarmonyOS

DeepSeek App Replica 的 HarmonyOS（OpenHarmony）适配版 —— 尽可能复刻 DeepSeek 官方手机端交互与视觉体验的客户端

[![Release](https://img.shields.io/github/v/release/forwardz666/DeepSeek-Re-for-HarmonyOS?style=flat-square&color=2563eb&label=Release)](https://github.com/forwardz666/DeepSeek-Re-for-HarmonyOS/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-HarmonyOS%20%2F%20OpenHarmony-0b57d4?style=flat-square)](https://github.com/forwardz666/DeepSeek-Re-for-HarmonyOS)
[![License](https://img.shields.io/badge/License-GPL%20v3-blue?style=flat-square)](LICENSE)

<br />

[**📥 前往 Releases 下载 HAP 安装包**](https://github.com/forwardz666/DeepSeek-Re-for-HarmonyOS/releases/latest) · [**反馈问题**](https://github.com/forwardz666/DeepSeek-Re-for-HarmonyOS/issues)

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
| 对话跳转（右侧轮次刻度 + 提问目录） | — | ✅（电脑悬停目录点击跳转；手机单击刻度跳转，长按竖条预览并拖动选轮） |
| 开发者诊断与日志导出 | — | ✅（全请求/错误/环境采集，导出文本+JSON 日志，保存到下载目录并拉起系统分享） |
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

### v1.0.83

本次发布是上次 v1.0.79 之后累计的全部更新（v1.0.80 → v1.0.83）：

- **对话分享为 HTML**：会话菜单新增「分享」，导出当前分支为单个离线 HTML，保存到 `Download/DeepSeek Re/` 后拉起系统分享面板；内置思考过程、搜索步骤、正文、公式/图表、来源与复制按钮，图片和 KaTeX 资源自包含，滚动条改细。
- **对话跳转**：聊天右侧新增轮次刻度，电脑端悬停展开提问目录点击跳转；手机端单击刻度直接跳转，长按显示「第 N 轮 · 提问摘要」并上下拖动选轮，松手跳转；旧消息未加载也能自动补齐后定位并短暂高亮。
- **开发者诊断完整版**：自动记录所有对话请求、响应、错误与警告、未捕获异常、运行环境、桥投递节奏和渲染统计，最近诊断本地缓存；新增「导出日志」，生成可读文本 + 完整 JSON 快照并自动脱敏，保存到下载目录后拉起系统分享面板。
- **回答与接口修复**：修复 Responses 网关先流式增量、再发完整快照导致的第三方回答重复显示。
- **侧栏细节**：历史列表滚动条轨道与侧栏同色，不再露出黑色背景；滑块改为贴边 2px 细条；会话菜单加入「分享」并收窄宽度。

更早版本的更新记录见 [CHANGELOG.md](./CHANGELOG.md)。

## 下载与安装

请前往 [GitHub Releases](https://github.com/forwardz666/DeepSeek-Re-for-HarmonyOS/releases) 页面获取最新发布的 HAP 文件。由于应用采用侧载方式分发（未上架应用市场），安装需要以下任一方式：

- **开发者模式 + hdc 安装（推荐）**：在设备的「设置 → 关于」中连点版本号开启开发者模式，随后：
  ```bash
  hdc install dsreplica-1.0.83-unsigned.hap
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
git clone https://github.com/forwardz666/DeepSeek-Re-for-HarmonyOS.git
cd DeepSeek-Re-for-HarmonyOS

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

> 命令行构建需要 **HarmonyOS SDK（API 26，含 HMS / ShareKit）**：`local.properties` 的 `sdk.dir` 指向包含 `default/openharmony` 与 `default/hms` 的 SDK 根目录（DevEco Studio 的 SDK 或本机影子 SDK 均可）。「分享」按钮会调用系统分享面板（ShareKit），因此工程级 `build-profile.json5` 声明了 `runtimeOS: HarmonyOS`；只有 OpenHarmony SDK 时无法编译分享功能。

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
