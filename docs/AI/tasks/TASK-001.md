# TASK-001

## Objective
建立 `webagent-kit` 的完整文档体系、上游 RustXNG `v1.5.0` 契约基准、下游 `pnpm add git+...#<commit-hash>` 接入指南以及 `TASK-001` ~ `TASK-015` 可执行任务清单。

## Scope
- 范围内：
  - 创建 `.gitignore`、`AGENTS.md`、`README.md`、`docs/CONSUMER_INTEGRATION.md`。
  - 创建 `docs/AI/` 核心规划文档（`GOAL.md`、`ARCHITECTURE.md`、`API_CONTRACT.md`、`DECISIONS.md`、`TASK_INDEX.md`、`SESSION_STATE.md`）。
  - 最小化校准 `docs/webagent-kit.md`，与 Git + Commit Hash 接入方式及 `pnpm` 规范保持一致。
  - 创建 `docs/AI/tasks/TASK-001.md` ~ `TASK-015.md`。
- 范围外：
  - 不创建 `package.json`、`tsconfig.json`、`src/` 或安装 npm 依赖。
  - 不执行 `git commit`、`git push` 或修改远程仓库。
  - 不提前生成尚未与源码对齐的 `docs/AI/SKILL.md`（留待 `TASK-013`）。

## Allowed Files
- 可修改：
  - `docs/webagent-kit.md`
- 可新建：
  - `.gitignore`
  - `AGENTS.md`
  - `README.md`
  - `docs/CONSUMER_INTEGRATION.md`
  - `docs/AI/GOAL.md`
  - `docs/AI/ARCHITECTURE.md`
  - `docs/AI/API_CONTRACT.md`
  - `docs/AI/DECISIONS.md`
  - `docs/AI/TASK_INDEX.md`
  - `docs/AI/SESSION_STATE.md`
  - `docs/AI/tasks/TASK-001.md` .. `TASK-015.md`

## Dependencies
无

## Inputs and Outputs
- 输入：`docs/webagent-kit.md` 原始需求、下游通过 `pnpm add git+<repo>#<hash>` 获得独立 `web_search` 的目标、内部 SDK 协同规范、以及已核实的 `RustXNG/RustXNG` `v1.5.0` 发布与 OpenAPI 信息。
- 输出：结构完整、链接有效、无本地机器绝对路径或密钥泄漏的文档与任务规范集合。
- 边界情况：
  - 明确区分 `webagent-kit`（MIT）与上游 `RustXNG`（`AGPL-3.0-or-later`）许可证边界。
  - 明确协调 `docs/webagent-kit.md` 中“安装时准备 Binary”与 `pnpm` Git 依赖构建受限/离线安全的要求（见 `ADR-002`）。

## Acceptance Criteria
- [x] 所有列出的根文档与 `docs/AI/` 文档已创建并相互一致。
- [x] `TASK-001.md` ~ `TASK-015.md` 均包含规定的全部 9 个标准章节。
- [x] 全部内部 Markdown 相对链接均可解析到真实文件。
- [x] 受追踪文件中不包含本机绝对路径、用户名、主机名或凭据。
- [x] 未引入任何源码脚手架、依赖安装或远程 Git 写入操作。

## Verification Commands
- 运行目录：仓库根目录
  - 检查文件清单与状态：`git status --short && find docs -type f | sort`
  - 校验任务模板章节、内部链接与敏感路径：执行只读 Node/Python 校验脚本，预期输出全部通过（exit code `0`）。

## Risks and Assumptions
- 假设上游 `RustXNG` 目标版本暂定 `v1.5.0`；若 `TASK-004` 实现时有新稳定版，须同步更新 `ARCHITECTURE.md`、`manifest.ts` 与 `DECISIONS.md`。
- 假设消费方主要使用 `pnpm` v10+/v12，需关注 `allowBuilds` 对 `prepare` 构建脚本的影响（已在 `docs/CONSUMER_INTEGRATION.md` 与 `TASK-012` 中覆盖）。

## Status
DONE
