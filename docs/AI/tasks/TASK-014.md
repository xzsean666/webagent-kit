# TASK-014

## Objective
添加可选、非阻塞的 Binary 预装脚本（`scripts/postinstall.mjs`）以及 GitHub Actions CI 基线工作流，确保仓库持续保持构建与离线测试健康，同时绝不因离线/受限网络阻断 `pnpm add`。

## Scope
- 范围内：
  - `scripts/postinstall.mjs`：
    - **首要检查**：若 `process.env.WEBAGENT_DOWNLOAD_ON_INSTALL !== "1"` 或 `process.env.WEBAGENT_SKIP_DOWNLOAD === "1"`，立即静默 `exit 0`（确保本地开发与默认 `pnpm install` 零噪音、零意外下载）。
    - 仅在显式开启时调用已编译的 `BinaryManager.ensureBinary()`；遇到网络失败、不支持平台或 `dist/` 尚未构建时仅向 `stderr` 打印单行提示并以 exit code `0` 退出，**绝不阻塞或弄失败 `pnpm install` / `pnpm add`**。
  - 在 `package.json` 谨慎评估是否挂载 `postinstall`（若挂载，必须确保 `prepare` 先于 `postinstall` 运行或脚本自身优雅跳过）。
  - `.github/workflows/ci.yml`：使用 `pnpm` + Node.js `20` 与 `22` 矩阵执行 `pnpm install --frozen-lockfile`、`pnpm run typecheck`、`pnpm run build`、`pnpm test`。
  - 补充 `scripts/postinstall.mjs` 单元测试（覆盖跳过开关、网络失败仍 exit `0`、未构建时仍 exit `0`）。
- 范围外：
  - 不在 CI 默认 Job 中访问公网下载真实 RustXNG Binary。
  - 不添加自动发布 npm 的 CD 工作流。

## Allowed Files
- 可修改：
  - `package.json`
  - `docs/CONSUMER_INTEGRATION.md`
  - `docs/AI/TASK_INDEX.md`
  - `docs/AI/SESSION_STATE.md`
  - `docs/AI/tasks/TASK-014.md`
- 可新建：
  - `scripts/postinstall.mjs`
  - `.github/workflows/ci.yml`
  - `tests/unit/postinstall.test.ts`

## Dependencies
- `TASK-011`（`DONE`）：`BinaryManager`、构建与离线集成测试套件已就绪。

## Inputs and Outputs
- 输入：环境变量 `WEBAGENT_DOWNLOAD_ON_INSTALL`、`WEBAGENT_SKIP_DOWNLOAD`、`WEBAGENT_CACHE_DIR`、`WEBAGENT_BINARY_PATH`、`CI`。
- 输出：始终 exit `0` 的非阻塞预装脚本，以及可运行的 GitHub Actions CI 工作流 YAML。
- 边界情况：
  - 在 `webagent-kit` 自身开发目录运行 `pnpm install` 时不能意外触发 34MB 下载。
  - 在 `dist/` 缺失（例如仅克隆后禁用 `prepare`）时不能因 `MODULE_NOT_FOUND` 报错退出非零。
  - CI YAML 必须锁定 action 主版本并启用 minimal permissions（`contents: read`）。

## Acceptance Criteria
- [ ] `node scripts/postinstall.mjs` 在默认未设环境变量、`WEBAGENT_SKIP_DOWNLOAD=1`、无 `dist/`、模拟网络错误四种场景均以 exit code `0` 退出（默认静默无输出）。
- [ ] 本仓库本地 `pnpm install` 不会在未显式 opt-in 时自动下载大文件。
- [ ] `.github/workflows/ci.yml` 语法合法，覆盖 Node `20` 与 `22` 的 `typecheck`、`build`、`test`。
- [ ] `pnpm run typecheck && pnpm run build && pnpm test` 全部通过。

## Verification Commands
- 运行目录：仓库根目录
  - `WEBAGENT_SKIP_DOWNLOAD=1 node scripts/postinstall.mjs`（预期 exit code `0`）
  - `pnpm run typecheck && pnpm run build && pnpm test`（预期 exit code `0`）
  - YAML 语法检查（如 `python3 -c "import yaml, sys; yaml.safe_load(open('.github/workflows/ci.yml'))"` 或等效工具）

## Risks and Assumptions
- `pnpm` v10+/v12 默认仍需消费方在 `allowBuilds` 中许可依赖生命周期脚本，因此 `postinstall` 只能作为锦上添花，真正兜底永远是 `BinaryManager.ensureBinary()` 的首次懒下载。

## Status
DONE
