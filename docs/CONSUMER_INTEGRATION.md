# 下游项目接入指南（Git + Commit Hash）

本文档说明其他 Node.js / TypeScript 项目如何通过 `pnpm add git+...#<commit-hash>` 接入 `webagent-kit`，让任意 Agent 获得独立的 `web_search` 能力，**完全不依赖 LLM 模型自带的联网搜索**。

> 说明：MVP 代码已落地并通过离线单元/集成测试及隔离 `pnpm` v12 `git+file://` 预演；AI Agent 快速接入参考见 [docs/AI/SKILL.md](AI/SKILL.md)。

## 1. 安装与版本锁定

使用 `xzsean666` 仓库地址与精确 Commit Hash 锁定依赖（避免漂移与私有源发版成本）：

```bash
# 切换 GitHub CLI 账号（如仓库为私有或需要鉴权）
gh auth switch --user xzsean666

# 获取目标 commit hash（在 webagent-kit 仓库执行 git rev-parse HEAD）
pnpm add git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>
```

等效 `package.json` 依赖声明：

```json
{
  "dependencies": {
    "webagent-kit": "git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>"
  }
}
```

也兼容 `npm` 安装：

```bash
npm install git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>
```

### `pnpm` 构建脚本许可（必看）

因为 `webagent-kit` 不在 Git 中提交 `dist/`，而是通过 `"prepare": "tsup"` 在安装时本地编译：

- 现代 `pnpm`（v10+ / v12）默认会拦截依赖生命周期脚本，未放行时会抛出 `ERR_PNPM_GIT_DEP_PREPARE_NOT_ALLOWED`。
- 实测（`pnpm v12.29.0` 安装 `git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>`）表明，消费项目 `pnpm-workspace.yaml` 的 `allowBuilds` **必须使用精确的 codeload tarball URL key**（裸包名 `webagent-kit: true` 或 `webagent-kit@0.1.0` 均不会匹配）：
  ```yaml
  allowBuilds:
    "webagent-kit@https://codeload.github.com/xzsean666/webagent-kit/tar.gz/<commit-hash>": true
  ```
- **每次升级 `<commit-hash>` 后**，同步更新 `allowBuilds` 中的精确 key，再执行 `pnpm install` 并确认 `node_modules/webagent-kit/dist/index.js` 存在。
- `prepare` 仅执行 `tsup` 编译（纯离线、秒级完成），**不会**在安装阶段强行下载 ~34MB 的 RustXNG Binary，也**不会**启动后台进程。
- 可选 `scripts/postinstall.mjs` 默认完全静默退出 `0`；仅在显式设置 `WEBAGENT_DOWNLOAD_ON_INSTALL=1`（且未设 `WEBAGENT_SKIP_DOWNLOAD=1`）时尝试非阻塞预下载。
- 若使用 Node `fetch` 在部分网络/代理环境下下载 ~34MB GitHub Release 较慢或超时，可用 `curl -fL` 预下载到缓存目录或通过 `WEBAGENT_BINARY_PATH` 指定本地已校验二进制。

### Binary 预装（可选，适用于 Docker / 离线前构建）

默认情况下，RustXNG Binary 会在首次调用 `web.search()` 或 `web.ensureReady()` 时自动下载、校验 SHA256 并缓存到用户目录。

若希望在容器构建阶段预先准备好 Binary：

```bash
pnpm exec webagent-kit install
```

如需在安装期显式跳过可选下载钩子（`TASK-014`），设置：

```bash
WEBAGENT_SKIP_DOWNLOAD=1 pnpm install
```

## 2. 禁用模型自带搜索，改为注册 `web_search` 工具

### 场景 A：接入 `ai-session`（推荐示例）

`webagent-kit` 不依赖 `ai-session`，其 `createWebSearchTool()` 返回的 `AgentToolDefinition` 在结构上直接兼容 `ai-session` 的 `ToolSpec`：

```typescript
import { WebAgentClient } from "webagent-kit";
import { createWebSearchTool } from "webagent-kit/adapters/agent";

const web = new WebAgentClient({
  // 默认 Local Mode；如需连接集中部署的 RustXNG：
  // mode: "remote",
  // baseUrl: process.env.WEBAGENT_REMOTE_URL,
  defaultTimeoutMs: 15_000,
});

const webSearchTool = createWebSearchTool(web, {
  name: "web_search",
  defaultMaxResults: 5,
  maxAllowedResults: 10,
  maxSnippetChars: 500,
});

// 注册到 ai-session client.tools
aiClient.tools.add(webSearchTool, "webagent-kit");

// 若业务此前启用了模型内置搜索（例如 Responses API built-in web_search），请将其关闭，
// 确保所有联网查询均走 webagent-kit 工具调用，结果可控且可审计。

// 应用优雅退出时释放本地 RustXNG 子进程
process.once("SIGTERM", () => {
  void web.close();
});
```

### 场景 B：接入任意 OpenAI / Anthropic / Gemini Tool Loop

```typescript
import { WebAgentClient } from "webagent-kit";
import {
  createWebSearchTool,
  toOpenAIFunctionTool,
} from "webagent-kit/adapters/agent";

const web = new WebAgentClient();
const tool = createWebSearchTool(web);

// 发送给模型的 tool definition（纯 JSON Schema）
const openAITool = toOpenAIFunctionTool(tool);

// 模型返回 tool_call("web_search", args) 后执行：
const result = await tool.execute(args, { signal: abortController.signal });
```

### 场景 C：作为 MCP stdio Server 接入 IDE / Desktop / MCP Client

`@modelcontextprotocol/sdk` 为可选 `peerDependency`（保持主 SDK 极简零膨胀）。使用 MCP 前请确保消费环境已安装 `@modelcontextprotocol/sdk`：

```bash
pnpm add @modelcontextprotocol/sdk
```

配置示例：

```json
{
  "mcpServers": {
    "webagent-search": {
      "command": "pnpm",
      "args": ["exec", "webagent-kit", "mcp"]
    }
  }
}
```

或全局 / `npx` 方式：

```bash
npx webagent-kit mcp
```

## 3. 运行模式选择建议

| 场景 | 推荐模式 | 说明 |
|---|---|---|
| 本地开发、单机 Agent、CLI 工具 | `local`（默认） | 自动下载/复用 RustXNG Binary，绑定 `127.0.0.1` 随机可用端口 |
| 多副本容器 / Serverless / 严格出口代理 | `remote` | 独立部署 1 个 RustXNG 实例，各业务容器配置 `mode: "remote"` + `baseUrl`，零本地下载开销 |
| CI 单元测试 | `remote` + mock server（或注入 `fetch`） | 无需访问公网和下载 ~34MB Binary |

## 4. 升级与热修复 Commit Hash 流程

当 `webagent-kit` 修复 Bug 或新增能力后：

1. 在 `webagent-kit` 仓库切换 `gh auth switch --user xzsean666`，跑通 `pnpm run typecheck && pnpm run build && pnpm test`。
2. 提交并推送至远端分支，获取最新 hash：`NEW_HASH=$(git rev-parse HEAD)`。
3. 回到消费项目，显式刷新到新 hash（避免命中 pnpm Git 缓存）：
   ```bash
   pnpm add git+https://github.com/xzsean666/webagent-kit.git#$NEW_HASH
   ```
4. 若消费项目 `pnpm-workspace.yaml` 配置了带 tarball hash 的 `allowBuilds`，同步更新该条目后重新执行 `pnpm install`。
5. 验证消费项目的 `typecheck`、`test` 与一次 `web_search` 调用。

## 5. 常见陷阱

1. **忘记调用 `web.close()` 或误以为 ToolRegistry 会自动关闭**：虽然 Local Mode 默认透传 `RUSTXNG_IDLE_TIMEOUT` 并注册 `process.on("exit")` 兜底清理，但长驻服务、测试脚本与 CLI 仍应持有 `WebAgentClient` 句柄并在 `finally` / `onModuleDestroy` 中显式调用 `await web.close()`（不要每请求 `new WebAgentClient()`）。
2. **宿主缓存误存失败结果**：若宿主框架启用了工具结果缓存且把“未抛错”视为成功，务必配置缓存判定（如 `shouldCache: (res) => res?.ok === true`），或给 `createWebSearchTool` 传入 `throwOnError: true`。
3. **模型内置搜索未关闭**：如果在 Responses API 中同时开启了厂商 `web_search` 与本工具，模型可能绕过本工具；应显式关闭模型内置搜索。
4. **搜索结果属于不可信外部数据**：`web_search` 返回的 `title` / `content` / `url` 均来自外部网页，Agent prompt 应将其视为不可信外部数据，防止 Prompt Injection。
5. **重复下载 Binary 与代理环境**：默认缓存位于系统标准用户缓存目录（可用 `WEBAGENT_CACHE_DIR` 覆盖），同机多项目可共享同一份已校验的 RustXNG Binary；Linux ARM64 预编译资产基于较高 glibc（Ubuntu 24.04 相当），较老 ARM64 发行版建议走 `mode: "remote"`。
6. **Edge / Workers 运行时隔离**：`webagent-kit` 依赖 `node:child_process`、`node:fs/promises`、`node:net`、`node:crypto`，仅可在 Node.js 运行时使用，切勿静态导入到 Cloudflare Workers / Edge 入口 bundle。
7. **跨入口错误判断**：捕获 `webagent-kit` 错误时优先使用 `isWebAgentError(err)`（基于 `Symbol.for`），避免不同子路径产物之间的 `instanceof` 失配。
