# webagent-kit

> 基于 RustXNG 的 Node.js / TypeScript Web Search SDK，让任意 AI Agent 通过 `pnpm add git+...#<commit-hash>` 获得独立、可复现的本地/远程 `web_search` 与 MCP 能力，而无需依赖模型自带的联网搜索。

> **当前状态**：已支持 `web_search` + `web_fetch`（Markdown/PDF 正文抓取）+ `enrichTopResults` 自动正文富化；71/71 离线测试、真实 `git+https://` 消费工程 E2E、以及真实 `RustXNG v1.5.0` 搜索/正文抓取/MCP stdio 冒烟测试全部通过。生产级 BYOK 搜索源配置见 [docs/RUSTXNG_PRODUCTION.md](docs/RUSTXNG_PRODUCTION.md)。

## 核心特性

- **不依赖模型内置搜索**：通过标准 Function Tool (`web_search`) 或 MCP stdio Server 提供确定性的网页搜索结果，适配任意 LLM / Agent 框架。
- **Git + Commit Hash 直装**：支持其他仓库直接通过 `pnpm add git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>` 安装锁定，无需私有 npm 源发版。
- **自动 Binary 管理**：按平台下载官方 RustXNG release binary，严格校验 pinned SHA256，不将二进制提交进 Git，也不 Fork 上游项目。
- **自动 Runtime 管理**：Local Mode 默认仅监听 `127.0.0.1` 随机可用端口，自动等待 `/readyz` 就绪，支持优雅关闭与空闲超时孤儿防护；Remote Mode 支持直连已部署实例。
- **框架无关**：零硬绑定 `ai-session`、LangChain 或厂商 SDK；导出的 `AgentToolDefinition` 可直接接入 `ai-session` `client.tools.add(...)`、OpenAI/Anthropic/Gemini Tool Loop 与 MCP 客户端。

## 安装（Git + Commit Hash，推荐）

```bash
# 使用 pnpm 锁定到指定 commit hash
pnpm add git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>

# 或使用 npm
npm install git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>
```

> 使用 `pnpm` v10+ / v12 时，由于本包不提交 `dist/`、依赖 `prepare` 脚本构建产物，消费方需在 `pnpm-workspace.yaml` 的 `allowBuilds`（或等效构建许可配置）中放行该 Git 依赖。详见 [docs/CONSUMER_INTEGRATION.md](docs/CONSUMER_INTEGRATION.md)。

## 用法示例

### SDK 直接调用

```typescript
import { WebAgentClient } from "webagent-kit";

const web = new WebAgentClient();

try {
  const res = await web.search({
    query: "AI Agent tools",
    maxResults: 5,
    language: "en",
  });
  console.log(res.results);
} finally {
  await web.close();
}
```

### Agent Tool 接入（不依赖模型自带搜索）

```typescript
import { WebAgentClient } from "webagent-kit";
import { createWebSearchTool } from "webagent-kit/adapters/agent";

const web = new WebAgentClient();
const webSearchTool = createWebSearchTool(web, { defaultMaxResults: 5 });

// 结构兼容 ai-session 的 ToolSpec（无硬依赖）
// aiClient.tools.add(webSearchTool);
```

### MCP Server

```bash
# @modelcontextprotocol/sdk 为可选 peerDependency，使用 MCP 前需确保已安装
pnpm add @modelcontextprotocol/sdk
npx webagent-kit mcp
```

完整接口契约与环境变量说明见 [docs/AI/API_CONTRACT.md](docs/AI/API_CONTRACT.md)。

## 文档导航

| 文档 | 说明 |
|---|---|
| [docs/webagent-kit.md](docs/webagent-kit.md) | 原始项目愿景与总体设计 |
| [docs/CONSUMER_INTEGRATION.md](docs/CONSUMER_INTEGRATION.md) | 下游项目通过 `pnpm add git+...#<hash>` 接入指南（含 `ai-session` / 通用 Tool Loop / MCP） |
| [AGENTS.md](AGENTS.md) | AI Agent 开发与协作规则 |
| [docs/AI/GOAL.md](docs/AI/GOAL.md) | MVP 目标与非目标边界 |
| [docs/AI/ARCHITECTURE.md](docs/AI/ARCHITECTURE.md) | 模块架构、平台矩阵、进程生命周期与安全边界 |
| [docs/AI/API_CONTRACT.md](docs/AI/API_CONTRACT.md) | SDK、RustXNG HTTP、Agent Tool、MCP 与 CLI 契约 |
| [docs/AI/DECISIONS.md](docs/AI/DECISIONS.md) | 关键架构决策记录（ADR-001 ~ ADR-012） |
| [docs/AI/TASK_INDEX.md](docs/AI/TASK_INDEX.md) | 任务索引与依赖顺序（TASK-001 ~ TASK-015） |
| [docs/AI/SKILL.md](docs/AI/SKILL.md) | 面向其他项目 AI Agent 的实测接入 Skill 文档 |
| [docs/RUSTXNG_PRODUCTION.md](docs/RUSTXNG_PRODUCTION.md) | 生产级 BYOK 搜索源（`full` profile）与代理环境 `/scrape` 配置指南 |
| [docs/AI/POST_MVP_DESIGN.md](docs/AI/POST_MVP_DESIGN.md) | Post-MVP 扩展设计（`web_fetch` / `web_engine_status` / 缓存等） |
| [docs/AI/SESSION_STATE.md](docs/AI/SESSION_STATE.md) | 当前开发进度与交接状态 |

## 开发命令

```bash
pnpm run typecheck && pnpm run build && pnpm test
```

## License

- `webagent-kit` 自身代码采用 [MIT License](LICENSE)。
- 底层运行时 `RustXNG`（`AGPL-3.0-or-later`）仅在用户环境按官方 release 动态下载并作为独立进程通过 loopback HTTP 调用，不包含在本仓库源码中。
