# TASK-003

## Objective
实现共享核心类型定义、typed `WebAgentError` 错误体系、环境变量配置解析（`resolveConfig`）、stderr 安全日志工具，以及覆盖 Linux glibc/musl、macOS 与 Windows 的平台检测与缓存路径解析模块。

## Scope
- 范围内：
  - `src/types/`：定义 `WebAgentMode`、`RustXngProfile`、`WebAgentClientOptions`、`SearchOptions`、`SearchResponse`、`SearchResult`、`HealthStatus`、`RuntimeInfo`、`ClientStatus`、`BinaryInfo`、`WebAgentLogger`。
  - `src/utils/errors.ts`：实现 `WebAgentError` 基类（附带 `Symbol.for("webagent-kit.WebAgentError")` 品牌标识）、`isWebAgentError()` 类型守卫及 `API_CONTRACT.md` 第 5 节列出的全部子类。
  - `src/utils/config.ts`：合并默认配置、环境变量（`WEBAGENT_*`）与显式 `options`，校验 `mode === "remote"` 必填合法 `http(s)` `baseUrl`、`host` 默认 `127.0.0.1` 等边界。
  - `src/utils/platform.ts`：检测 `platform`、`arch`、`libc`（Linux `gnu` vs `musl`）并映射到 RustXNG release target 与 OS 标准缓存目录。
  - `src/utils/logger.ts`：默认仅输出到 `stderr`（严禁写 `stdout`），支持用户自定义 logger 或静默模式。
  - 对应单元测试（不依赖网络或真实子进程）。
- 范围外：
  - 不发起网络请求或下载 Binary。
  - 不启动子进程。

## Allowed Files
- 可修改：
  - `src/index.ts`
  - `docs/AI/TASK_INDEX.md`
  - `docs/AI/SESSION_STATE.md`
  - `docs/AI/tasks/TASK-003.md`
- 可新建：
  - `src/types/index.ts`
  - `src/utils/errors.ts`
  - `src/utils/config.ts`
  - `src/utils/platform.ts`
  - `src/utils/logger.ts`
  - `src/utils/index.ts`
  - `tests/unit/config.test.ts`
  - `tests/unit/platform.test.ts`
  - `tests/unit/errors.test.ts`

## Dependencies
- `TASK-002`（`DONE`）：TypeScript、`tsup` 与 `vitest` 工程骨架可用。

## Inputs and Outputs
- 输入：`WebAgentClientOptions`、`process.env`、`process.platform`、`process.arch`（测试中可注入覆盖值）。
- 输出：
  - 强类型 `ResolvedConfig`、`PlatformTarget`、`WebAgentError` 实例。
  - `resolveCacheDir()` 返回跨平台缓存目录（尊重 `WEBAGENT_CACHE_DIR` / `XDG_CACHE_HOME` / `LOCALAPPDATA`）。
- 边界情况：
  - `mode: "remote"` 缺失 `baseUrl` 或协议非 `http:`/`https:` 时抛出 `InvalidConfigError`。
  - `baseUrl` 去除末尾多余斜杠以保证拼接稳定。
  - `WEBAGENT_PORT` / `WEBAGENT_IDLE_TIMEOUT` 非法数字时抛出 `InvalidConfigError`。
  - 不支持的组合（如 `win32/arm64`、`linux/arm64` musl、`linux/ia32`）抛出 `UnsupportedPlatformError` 并提示使用 `remote` 模式或 `binaryPath`。
  - `defaultLogger` 绝不调用 `console.log` 或写 `process.stdout`。

## Acceptance Criteria
- [ ] `API_CONTRACT.md` 第 5 节中的全部 11 个错误子类与 `isWebAgentError()` 守卫均已实现，包含 `code`、`retryable`、`Symbol.for` 品牌标识与可选 `cause`/`details`。
- [ ] `resolveConfig()` 遵循优先级：显式 `options` > `WEBAGENT_*` 环境变量 > 默认值。
- [ ] `detectPlatformTarget()` 正确区分 `linux-x64-gnu`、`linux-x64-musl`、`linux-arm64-gnu`、`darwin-arm64`、`darwin-x64`、`win32-x64`，并对未知组合抛出 `UnsupportedPlatformError`。
- [ ] 单元测试覆盖全部正常路径与非法输入边界，且零网络/文件系统副作用。
- [ ] `pnpm run typecheck && pnpm run build && pnpm test` 全部通过。

## Verification Commands
- 运行目录：仓库根目录
  - `pnpm run typecheck && pnpm run build && pnpm test`（预期 exit code `0`）

## Risks and Assumptions
- Linux musl 检测在 Node.js 中通常依赖 `process.report.getReport().header.glibcVersionRuntime`（需防御 `getReport` 被禁用或返回空值的情况，必要时辅以常见 `/lib/ld-musl-*` 存在性探测且支持测试注入）。
- 上游 `aarch64-unknown-linux-gnu` 构建于 Ubuntu 24.04 ARM64（glibc 高于 Debian 12 / Ubuntu 22.04），错误信息与文档需提示老旧 ARM64 发行版改用 `mode: "remote"` 或本地构建的 `binaryPath`。
- 默认 `idleTimeoutSeconds` 设为 `300`，`startupTimeoutMs` 为 `15000`，`shutdownTimeoutMs` 为 `5000`，`defaultTimeoutMs` 为 `15000`，`maxResponseBytes` 为 `10 * 1024 * 1024`（10 MiB）；若修改须同步 `API_CONTRACT.md`。

## Status
DONE
