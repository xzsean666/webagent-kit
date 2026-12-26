# webagent-kit

> 基于 RustXNG 的 Node.js / TypeScript Web Search SDK，为 AI Agent 提供本地搜索和 MCP 能力。

## 1. 项目简介

`webagent-kit` 是一个面向 Node.js / TypeScript 开发者的 Web Search 工具包。

基于 RustXNG 提供搜索能力，通过 npm 安装，自动下载和管理 RustXNG Runtime，让开发者无需手动部署搜索服务。

**核心目标：让 AI Agent 可以直接使用本地 Web Search，而不需要重复搭建搜索基础设施。**

## 2. 核心功能

- 自动检测系统平台并下载对应 RustXNG Binary。
- 自动管理本地 Runtime 的启动和关闭。
- 提供统一的 TypeScript Search API。
- 支持连接本地或远程 RustXNG。
- 提供通用 Agent Tool API。
- 支持 MCP Server。
- 提供简单 CLI 管理工具。

## 3. 技术栈

| 模块 | 技术 |
|---|---|
| 语言 | TypeScript |
| 运行环境 | Node.js |
| 包管理 | pnpm（仓库开发）；兼容 pnpm / npm 消费方安装 |
| 构建 | tsup |
| 参数校验 | Zod |
| HTTP | 原生 fetch |
| MCP | 官方 MCP SDK |
| 测试 | Vitest |
| 进程管理 | child_process |

## 4. 整体架构

项目分为四个主要模块：

1. **Core Client**：统一管理配置和 API 调用。
2. **Binary Manager**：负责 RustXNG Binary 下载、校验和缓存。
3. **Runtime Manager**：负责本地服务启动、健康检查和关闭。
4. **Agent Integration**：提供 Agent Tool API 和 MCP Server。

底层使用 RustXNG，不重新开发搜索引擎，也不 Fork 上游项目。

## 5. 运行模式

支持两种模式：

- **Local Mode**：自动下载并启动本地 RustXNG。
- **Remote Mode**：连接用户已经部署的 RustXNG，不管理远程进程。

默认使用 Local Mode。

## 6. SDK 使用方式

推荐通过 Git + Commit Hash 锁定安装（供内部或其他项目直接接入，无需等待 npm 发版）：

```bash
pnpm add git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>
```

也兼容 npm 安装（若后续发布到 npm registry）：

```bash
npm install webagent-kit
```

详细接入、构建脚本放行（`allowBuilds`）与更新 Commit Hash 流程见 [CONSUMER_INTEGRATION.md](CONSUMER_INTEGRATION.md)。

使用：

```typescript
import { WebAgentClient } from "webagent-kit";

const web = new WebAgentClient();

const results = await web.search({
  query: "AI Agent tools"
});

console.log(results);

await web.close();
```

首次使用时自动准备和启动 Runtime。

## 7. MCP 支持

提供本地 MCP Server，让 Claude Desktop、IDE 和其他 MCP 客户端可以直接使用搜索能力。

启动：

```bash
npx webagent-kit mcp
```

MVP 首先提供：

- `web_search`

后续可以扩展：

- `web_fetch`
- `web_research`
- `web_engine_status`

## 8. 项目结构

```text
webagent-kit/
├── src/
│   ├── client/
│   ├── binary/
│   ├── runtime/
│   ├── api/
│   ├── adapters/
│   │   ├── agent/
│   │   └── mcp/
│   ├── cli/
│   └── utils/
├── scripts/
├── tests/
├── docs/
├── package.json
├── tsconfig.json
├── README.md
└── LICENSE
```

## 9. MVP 开发计划

按照以下顺序开发：

| 阶段 | 开发内容 |
|---|---|
| Phase 1 | 项目初始化、Binary 下载和校验 |
| Phase 2 | Runtime 启动、关闭和健康检查 |
| Phase 3 | TypeScript Search API |
| Phase 4 | 通用 Agent Tool API |
| Phase 5 | MCP Server 和 CLI |
| Phase 6 | 测试、文档和 npm 发布 |

第一阶段只保证核心搜索能力稳定，不急于实现复杂功能。

## 10. 后续规划

MVP 完成后逐步增加：

- Web Fetch
- Web Scrape
- Search Cache
- Web Research
- 更多搜索后端
- LangChain 等框架适配器

## 11. 关键设计原则

- 不 Fork RustXNG。
- 默认不需要第三方搜索 API Key。
- npm/pnpm 安装时构建 `dist/` 且不启动后台服务；Binary 支持按需自动下载或显式 CLI 预装（不因离线/受限构建环境阻塞 `pnpm add`）。
- 首次初始化（或显式调用 `ensureReady()`）时自动补装缺失的 Binary。
- 下载后必须对照 pinned manifest 校验 SHA256。
- 默认使用 Local Mode 并监听 `127.0.0.1` 动态可用端口（可显式指定端口，上游默认端口 `29483`）。
- 不依赖 LLM 模型自带的联网搜索能力，所有 `web_search` 均由 RustXNG 执行。
- 支持 Local 和 Remote 两种模式。
- 不绑定任何 Agent 框架。
- MCP 作为独立集成模块。
- 默认只监听本地地址，不暴露公网。
- 保持架构简单，避免过度设计。

## 12. 项目最终目标

将 RustXNG 的 Binary 管理、Runtime 管理、Web Search API、Agent Tool API 和 MCP Server 整合到一个可复用的 TypeScript 包中。

开发者只需要：

```bash
pnpm add git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>
```

即可在自己的 AI Agent 项目中获得独立的 Web Search 能力（不依赖模型自身联网），或者通过 MCP 接入其他 AI 客户端。

**让 Web Search 成为 AI Agent 可以直接使用的基础能力。**

> 工程落地规范与任务拆解见：[GOAL.md](AI/GOAL.md)、[ARCHITECTURE.md](AI/ARCHITECTURE.md)、[API_CONTRACT.md](AI/API_CONTRACT.md)、[DECISIONS.md](AI/DECISIONS.md)、[TASK_INDEX.md](AI/TASK_INDEX.md)。