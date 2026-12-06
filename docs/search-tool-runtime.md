# 外部模型联网搜索工具运行时

## 能力

- `deepseek-server`：DeepSeek 原生服务端搜索。
- `openai-responses`：标准 OpenAI Responses 工具调用，App 执行 `web_search`。
- `openai-chat`：标准 OpenAI Chat Completions `tool_calls`，App 执行 `web_search`。
- `anthropic-messages`：Anthropic Messages `tool_use` / `tool_result`，App 执行 `web_search`。
- `none`：模型不支持联网搜索，输入框搜索开关禁用。

## 工具循环

```text
模型 tool_call
  -> App 解析 query
  -> DeepSeek Search API
  -> function_call_output
  -> 模型继续生成
```

工具：`web_search` + `read_url`。

限制与 DeepSeek 联网工具对齐：每次回答约最多 20 次工具调用；单轮最多 10 个调用；每个回答最多读取 10 个网页；query 去重。
Chat Completions 的工具参数按 SSE chunk 聚合，结果通过 assistant tool_calls + tool 消息回填。
Anthropic Messages 使用 `input_json_delta` 聚合参数，通过 `tool_use` / `tool_result` 消息回填。

## 历史

网页读取优先调用 DeepSeek Fetch API（`/v1/tools/fetch`），失败时才回退到原生 HTTP/fetch。

客户端搜索步骤与来源转换为现有 `server_tool_use` / `web_search_tool_result` 块，
因此复用现有聊天历史和导出归档结构，数据库 schema 不变。

## 当前范围

- 支持标准 OpenAI Responses、OpenAI Chat Completions 和 Anthropic Messages 工具协议。
- 提供 `web_search` 和 `read_url`。
- 非工具模型不保留一次性预搜索降级。
- 服务商设置提供“测试工具调用”，只验证标准工具调用，不执行真实搜索。
