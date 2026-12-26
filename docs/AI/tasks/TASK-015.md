# TASK-015

## Objective
（Post-MVP 规划任务）评估并设计在 `webagent-kit` MVP 稳定后扩展 `web_fetch`（对应 RustXNG `/scrape`）、`web_scrape`、`web_research`（对应 `/research` SSE/NDJSON）、`web_engine_status`（对应 `/readyz` & `/stats/errors`）以及可选搜索缓存的接口方案与安全边界。

## Scope
- 范围内：
  - 基于届时最新 `RustXNG` OpenAPI 规范，设计新增方法签名、MCP 工具清单、Token 预算控制、SSRF/robots.txt 边界与错误模型。
  - 在 `docs/AI/DECISIONS.md` 补充对应 ADR，并将实际实现拆分为独立后续任务（`TASK-016`+）。
- 范围外：
  - 本任务仅输出设计文档与后续任务拆分，不实现业务代码。
  - 不阻塞 MVP（`TASK-001` ~ `TASK-014`）交付与使用。

## Allowed Files
- 可修改：
  - `docs/AI/API_CONTRACT.md`
  - `docs/AI/DECISIONS.md`
  - `docs/AI/TASK_INDEX.md`
  - `docs/AI/SESSION_STATE.md`
  - `docs/AI/tasks/TASK-015.md`
- 可新建：
  - `docs/AI/POST_MVP_DESIGN.md`

## Dependencies
- `TASK-013`（`DONE`）：MVP 核心、Git+Hash 消费验证与 `SKILL.md` 已完成。

## Inputs and Outputs
- 输入：MVP 真实使用反馈、上游 `RustXNG` `/scrape`、`/extract`、`/crawl`、`/research`、`/stats/errors` OpenAPI 规范。
- 输出：`docs/AI/POST_MVP_DESIGN.md` 与后续实现任务草案（优先覆盖 `web_fetch` 与 `web_engine_status`）。
- 边界情况：
  - 需明确 `clean` profile 下抓取 URL 行为、单页正文字符/token 上限、以及 Prompt Injection 隔离策略。
  - 需明确会话内 URL 白名单限制（参考上游 MCP `read_page` 仅允许读取同会话 `search` 返回 URL 的安全设计）。

## Acceptance Criteria
- [ ] 完成 `web_fetch`、`web_scrape`、`web_research`、`web_engine_status` 与缓存的可行性及风险评估。
- [ ] 明确 SSRF、robots.txt、体积上限与 token 预算控制方案。
- [ ] 输出可按单任务粒度执行的 `TASK-016`+ 拆分草案。

## Verification Commands
- 运行目录：仓库根目录
  - 检查新增文档链接有效性及与 `API_CONTRACT.md` / `DECISIONS.md` 一致性。

## Risks and Assumptions
- 上游 RustXNG 仍在快速迭代（如 `v1.5.0` 发布于 2026-12-25），具体扩展接口须在启动本任务时重新核对最新 OpenAPI。

## Status
DONE
