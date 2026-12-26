# TASK-013

## Objective
按内部 SDK 协同规范生成基于**真实源码与实测输出**的 `docs/AI/SKILL.md`，并同步更新 `README.md`、`docs/CONSUMER_INTEGRATION.md` 与 `docs/AI/API_CONTRACT.md`，确保其他项目的 AI Agent 可以零成本接入 `webagent-kit`。

## Scope
- 范围内：
  - 基于实际 `package.json`、`src/index.ts`、`dist/*.d.ts`、`tests/` 及 `TASK-012` 实测结果，编写 `docs/AI/SKILL.md`（包含：模块定位、Git+Hash 依赖声明、完整导出 API 清单、最小可运行用例、`ai-session` / 通用 Tool Loop / MCP 三种接入模板、关闭模型内置搜索提示、常见陷阱与热修复 SOP）。
  - 更新 `README.md` 中“当前状态”标记（MVP 完成）、真实用法示例与文档导航链接（补充 `docs/AI/SKILL.md`）。
  - 检查并校准 `docs/AI/API_CONTRACT.md`、`docs/CONSUMER_INTEGRATION.md`、`AGENTS.md` 与实际代码完全一致（无漂移字段名或过期预览说明）。
- 范围外：
  - 不修改 `src/` 实现代码（若发现文档与实现不一致且属于 Bug，新建任务或先确认修复范围）。
  - 不写入本机绝对路径、密钥或测试临时 Hash。

## Allowed Files
- 可修改：
  - `README.md`
  - `AGENTS.md`
  - `docs/CONSUMER_INTEGRATION.md`
  - `docs/AI/API_CONTRACT.md`
  - `docs/AI/TASK_INDEX.md`
  - `docs/AI/SESSION_STATE.md`
  - `docs/AI/tasks/TASK-013.md`
- 可新建：
  - `docs/AI/SKILL.md`

## Dependencies
- `TASK-012`（`DONE`）：Git+Hash 消费工程端到端验证通过，公共导出与 `allowBuilds` 步骤已固化。

## Inputs and Outputs
- 输入：`src/`、`dist/*.d.ts`、`package.json`、`TASK-012` 实测结果与内部 SDK `SKILL.md` 标准骨架。
- 输出：准确、可直接供其他仓库 AI Agent 阅读与复制的 `docs/AI/SKILL.md` 及同步更新后的全部文档。
- 边界情况：
  - 所有代码示例里的 import 路径、选项名与返回字段必须与真实 `dist/*.d.ts` 严格一致。
  - 若 `TASK-012` 中发现某项导出或 CLI flag 与原计划有差异，必须同步修正 `API_CONTRACT.md` 并注明原因。

## Acceptance Criteria
- [ ] `docs/AI/SKILL.md` 已创建，覆盖模块定位、依赖声明、导出清单、最小用例（SDK / `ai-session` / MCP）与常见陷阱。
- [ ] `README.md`、`AGENTS.md`、`docs/CONSUMER_INTEGRATION.md`、`docs/AI/API_CONTRACT.md` 与真实源码零漂移。
- [ ] 全部内部 Markdown 链接有效，零本机路径或密钥泄漏。

## Verification Commands
- 运行目录：仓库根目录
  - 检查内部链接与敏感路径（只读脚本）
  - 核对 `docs/AI/SKILL.md` 中引用的导出名是否真实存在于 `dist/index.d.ts`、`dist/adapters/agent.d.ts`、`dist/adapters/mcp.d.ts`

## Risks and Assumptions
- `SKILL.md` 必须反映真实交付状态，禁止保留“假设已实现”但实际未导出的接口。

## Status
DONE
