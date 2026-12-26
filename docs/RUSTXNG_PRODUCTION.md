# RustXNG 生产级高质量配置指南（BYOK / Full Profile / 正文抓取）

`webagent-kit` 默认使用 `RustXNG v1.5.0` 的 **`full` profile**（完全免费、无需任何第三方 API Key；`full` 包含全部 41 个免 Key 引擎，未配置 Key 的 BYOK 引擎会自动跳过）。实测结论如下：

- **适合直接用的场景**：英文官网、技术文档、GitHub、Stack Overflow、MDN、npm、crates.io、arXiv、Wikipedia，配合 `web_fetch`（`/scrape`）可直接拿到干净的结构化 Markdown 正文。
- **需要升级配置的生产场景**：中文通用问答、新闻时效、高召回率商业搜索（因为 `standard` 下的 `mwmbl` 匿名配额仅 1,000 次/月、1 req/s 且数据为 `CC BY-NC-SA 4.0`；DuckDuckGo / Brave HTML / Bing / Qwant / Yandex 等均因 CAPTCHA/403/429 默认禁用）。

## 1. 启用 `profile: "full"`（零代码改动，立即可用）

`RustXNG` 的 `full` profile 会自动启用下列已审阅的 BYOK API 搜索源（未设置对应环境变量时启动会自动跳过）：

| 环境变量 | 引擎 | 说明 |
|---|---|---|
| `EXA_API_KEY` | `exaapi` | 语义搜索 API（`full` 默认启用 `lite` + 500 字 highlights，`weight = 2.0`） |
| `DEEPSEEK_API_KEY` | `deepseek` | 按量计费 Search & Fetch API（也支持 `[fetch] provider = "deepseek"`，解决有代理时 `/scrape` 不可用问题） |
| `PERPLEXITY_API_KEY` | `perplexity` | 官方 Search API（默认 `fast` / `web`） |
| `LINKUP_API_KEY` | `linkup` | 官方 Search API |
| `CONTEXT_DEV_API_KEY` | `context_dev` | 按积分计费的 Search API |

由于 `RuntimeManager` 会向 `rustxng` 子进程透传环境变量，只需这样初始化即可：

```ts
import { WebAgentClient } from "webagent-kit";
import {
  createWebSearchTool,
  createWebFetchTool,
} from "webagent-kit/adapters/agent";

// 启动前设置 EXA_API_KEY / DEEPSEEK_API_KEY / PERPLEXITY_API_KEY / LINKUP_API_KEY 之一
const web = new WebAgentClient({
  profile: "full",
  defaultTimeoutMs: 20_000,
});

// 方案 A：搜索时自动抓取前 2 条结果的干净 Markdown 正文（失败自动降级为摘要）
const searchTool = createWebSearchTool(web, {
  defaultMaxResults: 5,
  enrichTopResults: 2,
  enrichMaxChars: 2_500,
});

// 方案 B：暴露独立的 web_fetch 工具供 AI 按需精读网页 / PDF
const fetchTool = createWebFetchTool(web, {
  maxContentChars: 8_000,
});
```

## 2. 代理环境下启用正文抓取（`/scrape`）

实测说明：默认 `direct` 抓取模式下，如果环境变量设置了 `http_proxy` / `https_proxy`，RustXNG `/scrape` 会返回 `502`：

> `page reads are unavailable with configured proxies: destination validation requires direct connections`

生产环境二选一：
1. **直连环境（推荐）**：不要给运行 `rustxng` 的容器/进程配置 `HTTP_PROXY` / `HTTPS_PROXY`。
2. **必须走代理/云端 Fetch**：在自定义 `rustxng.toml` 中配置 DeepSeek Fetch API，并通过 `configPath` 传入：

```toml
# rustxng.toml（通过 WebAgentClient({ profile: "full", configPath: "./rustxng.toml" }) 挂载）
[fetch]
provider = "deepseek"
```

## 3. 免 Key 场景下提升技术搜索信噪比

即使暂时不配 API Key，做编程/技术 Agent 时也可以显式指定垂直引擎（避免被 `mwmbl` 泛词结果或中文维基全文检索稀释）：

```ts
const searchTool = createWebSearchTool(web, {
  defaultEngines: ["github", "mdn", "stack overflow", "npm", "crates.io", "arxiv", "wikipedia"],
  enrichTopResults: 2,
  enrichMaxChars: 2_000,
});
```

## 4. 集中部署 Remote Mode（多副本容器推荐）

生产多副本服务建议独立部署 1 个配置好 `full` + API Key 的 `rustxng` 实例，业务侧全部走：

```ts
const web = new WebAgentClient({
  mode: "remote",
  baseUrl: process.env.WEBAGENT_REMOTE_URL,
});
```

## 5. 合规提醒
- 上游 `RustXNG` 的 `AGPL-3.0-or-later` 协议仅覆盖软件代码，不授予第三方搜索源结果存储/再分发的许可；请遵守各 BYOK API 提供商的服务条款与配额要求。
