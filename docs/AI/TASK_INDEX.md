# Task Index

状态流转：`TODO -> IN_PROGRESS -> REVIEW -> DONE`（或 `BLOCKED`）。  
每次会话专注推进**一个任务**，仅在前置依赖全部为 `DONE` 时开始下一个 `TODO` 任务。

| Task | Title | Phase | Dependencies | Est. | Status | Spec |
|---|---|---|---|---|---|---|
| TASK-001 | 初始化项目文档体系、架构契约与任务规划 | Bootstrap | 无 | 30m | DONE | [TASK-001.md](tasks/TASK-001.md) |
| TASK-002 | 初始化 TypeScript/pnpm 包骨架、`tsup` 双格式构建与 Git 依赖 `prepare` | Phase 1 | TASK-001 | 45m | DONE | [TASK-002.md](tasks/TASK-002.md) |
| TASK-003 | 实现共享类型、错误体系、环境变量配置解析与平台检测 | Phase 1 | TASK-002 | 60m | DONE | [TASK-003.md](tasks/TASK-003.md) |
| TASK-004 | 实现 RustXNG 版本清单、SHA256 校验、原子下载与 Binary 缓存管理 | Phase 1 | TASK-003 | 90m | DONE | [TASK-004.md](tasks/TASK-004.md) |
| TASK-005 | 实现 Runtime 进程管理（动态端口、就绪探针、优雅关闭与孤儿防护） | Phase 2 | TASK-004 | 90m | DONE | [TASK-005.md](tasks/TASK-005.md) |
| TASK-006 | 实现 RustXNG HTTP Search Client（`format=json`、Zod 校验、响应标准化） | Phase 3 | TASK-003 | 75m | DONE | [TASK-006.md](tasks/TASK-006.md) |
| TASK-007 | 实现 `WebAgentClient` 门面（Local/Remote 编排、并发防抖与生命周期） | Phase 3 | TASK-005, TASK-006 | 60m | DONE | [TASK-007.md](tasks/TASK-007.md) |
| TASK-008 | 实现框架无关 `web_search` Agent Tool 适配器（兼容 `ai-session` / OpenAI / Anthropic） | Phase 4 | TASK-007 | 60m | DONE | [TASK-008.md](tasks/TASK-008.md) |
| TASK-009 | 实现本地 MCP stdio Server（`web_search` 与 stdout 纯净性保护） | Phase 5 | TASK-007, TASK-008 | 75m | DONE | [TASK-009.md](tasks/TASK-009.md) |
| TASK-010 | 实现 `webagent-kit` CLI（`install`、`status`、`search`、`mcp`、`--version`） | Phase 5 | TASK-004, TASK-007, TASK-009 | 60m | DONE | [TASK-010.md](tasks/TASK-010.md) |
| TASK-011 | 添加本地 Fake RustXNG 集成测试与跨平台边界覆盖 | Phase 6 | TASK-007, TASK-008, TASK-009, TASK-010 | 90m | DONE | [TASK-011.md](tasks/TASK-011.md) |
| TASK-012 | 端到端验证 `pnpm add git+...#<commit-hash>` 消费工程与非模型内置 `web_search` | Phase 6 | TASK-011 | 60m | REVIEW | [TASK-012.md](tasks/TASK-012.md) |
| TASK-013 | 编写实测版 `docs/AI/SKILL.md` 并同步 `README.md` 与接入文档 | Phase 6 | TASK-012 | 45m | DONE | [TASK-013.md](tasks/TASK-013.md) |
| TASK-014 | 添加可选/非阻塞 Binary 预装钩子与 GitHub Actions CI 基线 | Phase 6 | TASK-011 | 45m | DONE | [TASK-014.md](tasks/TASK-014.md) |
| TASK-015 | （Post-MVP）扩展 `web_fetch` / `web_scrape` / `web_research` / `web_engine_status` 设计 | Post-MVP | TASK-013 | 60m | DONE | [TASK-015.md](tasks/TASK-015.md) |

## Dependency Graph

```mermaid
flowchart LR
    T1["TASK-001\nDocs & Plan"] --> T2["TASK-002\nScaffold & Build"]
    T2 --> T3["TASK-003\nTypes / Config / Platform"]
    T3 --> T4["TASK-004\nBinary Manager"]
    T3 --> T6["TASK-006\nHTTP Search Client"]
    T4 --> T5["TASK-005\nRuntime Manager"]
    T5 --> T7["TASK-007\nWebAgentClient"]
    T6 --> T7
    T7 --> T8["TASK-008\nAgent Tool Adapter"]
    T7 --> T9["TASK-009\nMCP Server"]
    T8 --> T9
    T4 --> T10["TASK-010\nCLI"]
    T7 --> T10
    T9 --> T10
    T7 --> T11["TASK-011\nIntegration Tests"]
    T8 --> T11
    T9 --> T11
    T10 --> T11
    T11 --> T12["TASK-012\nGit+Hash Consumer E2E"]
    T11 --> T14["TASK-014\nPostinstall Hook & CI"]
    T12 --> T13["TASK-013\nSKILL.md & Docs Sync"]
    T13 --> T15["TASK-015\nPost-MVP Design"]
```

## Notes
- `TASK-002` ~ `TASK-011`、`TASK-013`、`TASK-014`、`TASK-015` 均已实现并验证完成。
- `TASK-012` 已完成路径 B（临时隔离消费工程 `pnpm add git+file://...#<hash>` 预演，覆盖 `allowBuilds`、`dist/` 构建、极简依赖、ESM/CJS、CLI、`createWebSearchTool` 与可选 peer 错误提示），状态置为 `REVIEW`，待用户确认执行 `git commit` + `git push` 至 `origin` 后完成路径 A（`git+https://github.com/xzsean666/webagent-kit.git#<commit-hash>`）最终验收。
- `TASK-015` 属 Post-MVP 设计规划，设计稿已写入 `docs/AI/POST_MVP_DESIGN.md`，不阻塞 MVP 交付。
