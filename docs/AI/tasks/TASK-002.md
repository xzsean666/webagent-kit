# TASK-002

## Objective
初始化 `webagent-kit` 的 TypeScript / `pnpm` 包骨架与 `tsup` 双格式构建配置，确保项目在未提交 `dist/` 的前提下可通过 `"prepare": "tsup"` 完成离线构建并导出主入口、适配器子路径及 CLI `bin`。

## Scope
- 范围内：
  - 创建 `package.json`（含 `name: "webagent-kit"`、`type: "module"`、`engines.node: ">=20.0.0"`、`exports`、`bin`、`files`、`prepare`、`scripts`、`repository`、`license: "MIT"`、`peerDependencies` 与 `peerDependenciesMeta`）。
  - 安装唯一运行时依赖（`zod` 锁定 `^3.25.0`）、可选 peer 依赖（`@modelcontextprotocol/sdk` 放入 `peerDependencies` + `peerDependenciesMeta.optional: true`，同时加入 `devDependencies` 供构建/测试）与开发依赖（`tsup` 锁定 `^8.3.6`、`typescript`、`vitest`、`@types/node`）。
  - 在 `tsup.config.ts` 中将 `@modelcontextprotocol/sdk` 标记为 `external`，并通过 `define` 注入构建期版本常量 `__WEBAGENT_VERSION__`。
  - 创建 `tsconfig.json`、`tsup.config.ts`、`vitest.config.ts`、`LICENSE`（MIT）与空/占位最小入口文件（`src/index.ts`、`src/adapters/agent/index.ts`、`src/adapters/mcp/index.ts`、`src/cli/index.ts`）。
  - 生成 `pnpm-lock.yaml` 并验证 `typecheck`、`build`、`test` 链路与 `dist/cli.js` 可执行 shebang。
- 范围外：
  - 不实现 Binary 下载、Runtime 启动、Search HTTP 客户端或 MCP 逻辑。
  - 不提交 `dist/` 到 Git，不修改 `postinstall` 钩子。
  - 不执行 `git commit` 或 `git push`。

## Allowed Files
- 可修改：
  - `docs/AI/TASK_INDEX.md`
  - `docs/AI/SESSION_STATE.md`
  - `docs/AI/tasks/TASK-002.md`
- 可新建：
  - `package.json`
  - `pnpm-lock.yaml`
  - `tsconfig.json`
  - `tsup.config.ts`
  - `vitest.config.ts`
  - `LICENSE`
  - `src/index.ts`
  - `src/adapters/agent/index.ts`
  - `src/adapters/mcp/index.ts`
  - `src/cli/index.ts`
  - `tests/unit/smoke.test.ts`

## Dependencies
- `TASK-001`（`DONE`）：文档体系、导出布局（`ADR-007`）与依赖策略（`ADR-004`、`ADR-011`）已确认。

## Inputs and Outputs
- 输入：`docs/AI/ARCHITECTURE.md` 第 2–3 节、`docs/AI/API_CONTRACT.md` 第 1 节、`docs/AI/DECISIONS.md`（`ADR-002`、`ADR-004`、`ADR-007`、`ADR-011`）。
- 输出：
  - `dist/index.{js,cjs,d.ts,d.cts}`
  - `dist/adapters/agent.{js,cjs,d.ts,d.cts}`
  - `dist/adapters/mcp.{js,cjs,d.ts,d.cts}`
  - `dist/cli.js`（首行包含 `#!/usr/bin/env node` 且具备可执行权限）
- 边界情况：
  - `pnpm-lock.yaml` 与 `package.json` 必须避免写入本机绝对路径或私有源地址。
  - 确认 `prepare` 仅执行 `tsup`，纯离线且不拉起任何子进程或下载操作。
  - 若 `pnpm` 对依赖（如 `esbuild`）提示构建许可，按 `pnpm` 当前版本规范配置最小必要项并在任务备注说明。

## Acceptance Criteria
- [ ] `package.json` 正确配置 `exports`（`.`、`./adapters/agent`、`./adapters/mcp`、`./package.json`）、`bin.webagent-kit`、`prepare: "tsup"`、`engines.node: ">=20.0.0"`，`dependencies` 仅含 `zod`，`@modelcontextprotocol/sdk` 为 optional `peerDependency`。
- [ ] `tsup.config.ts` 已将 `@modelcontextprotocol/sdk` 设为 `external` 并注入 `__WEBAGENT_VERSION__`。
- [ ] `pnpm run typecheck`、`pnpm run build`、`pnpm test` 全部通过（exit code `0`）。
- [ ] `dist/cli.js` 首行为 `#!/usr/bin/env node` 且 `node dist/cli.js --help` 或占位执行不报错。
- [ ] ESM `import` 与 CJS `require` 均可正确加载主入口及两个 adapter 子路径产物。
- [ ] `git status --short` 中不出现 `dist/` 或 `node_modules/`。

## Verification Commands
- 运行目录：仓库根目录
  - `pnpm run typecheck && pnpm run build && pnpm test`（预期 exit code `0`，全部测试通过）
  - `node -e "import('./dist/index.js').then(() => import('./dist/adapters/agent.js')).then(() => import('./dist/adapters/mcp.js')).then(() => console.log('esm ok'))"`（预期输出 `esm ok`）
  - `node -e "require('./dist/index.cjs'); require('./dist/adapters/agent.cjs'); require('./dist/adapters/mcp.cjs'); console.log('cjs ok')"`（预期输出 `cjs ok`）
  - `head -n 1 dist/cli.js`（预期输出 `#!/usr/bin/env node`）
  - `git status --short`（确认无 `dist/` / `node_modules/`）

## Risks and Assumptions
- `tsup` 在同时输出 ESM + CJS 与 `.d.ts` 时可能对 `cli.ts` 生成多余类型文件或丢失 `chmod +x`；需在 `tsup.config.ts` 中将 CLI 与库入口分开配置或使用 `onSuccess` 确保可执行权限。
- `@modelcontextprotocol/sdk` 在 CJS 输出时的兼容性需实测；因已设为 `external` 且改为按需动态 `import()`，主入口与 `./adapters/agent` 不会受其影响；若 `./adapters/mcp` 的 CJS 场景仍有 interop 问题，应在 `DECISIONS.md` 记录并通过调整 `./adapters/mcp` 导出策略解决。
- 避免盲目升级至 `zod@4` 或 `tsup@9`，MVP 期间分别锁定 `zod@^3.25.0`（兼容 `zod-to-json-schema@^3.25.1` 及 `@modelcontextprotocol/sdk` peer 范围）与 `tsup@^8.3.6`。

## Status
DONE
