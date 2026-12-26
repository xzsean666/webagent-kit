# TASK-004

## Objective
实现基于 pinned `RustXNG` `v1.5.0` 发布清单的 `BinaryManager`，支持按平台流式下载、严格 SHA256 校验、跨进程并发锁保护、原子落盘缓存及 `binaryPath` 覆写。

## Scope
- 范围内：
  - `src/binary/manifest.ts`：固定 `PINNED_RUSTXNG_VERSION = "v1.5.0"` 及 6 个官方目标的资产文件名与精确 SHA256（来自上游 `release-manifest.json`）。
  - `src/binary/downloader.ts`：基于原生 `fetch` 的 HTTPS 流式下载（支持 `downloadBaseUrl` 供镜像或本地 HTTP 测试服覆写）、增量 SHA256 计算、校验失败清理临时文件、POSIX `chmod 0o755`、原子 `rename`。
  - `src/binary/manager.ts`：`BinaryManager` 提供 `resolveInstalled()`、`ensureBinary({ force?, signal? })`、`getCachePath()`；支持 `binaryPath` 优先直通、缓存命中校验、文件锁防并发踩踏、`autoDownload: false` 清晰报错，并接受仅代码级的构造函数可选参数 `manifest?: RustXngReleaseManifest`（默认真实 `RUSTXNG_RELEASE_MANIFEST`，**不**暴露给 env 或 CLI，专供 `TASK-011` 离线闭环测试）。
  - 单元测试：通过本地临时 HTTP server + 伪造可执行文件覆盖命中缓存、下载成功、SHA256 不匹配清理、并发下载锁、超时/取消、`force` 重下、`binaryPath` 覆写。
- 范围外：
  - 不启动 RustXNG 服务进程。
  - 不在安装期自动运行下载（可选 `postinstall` 在 `TASK-014`）。
  - 不下载 `rustxng-index` 或 `rustxng-wikidump`（上游 Release 未包含）。

## Allowed Files
- 可修改：
  - `src/index.ts`
  - `docs/AI/TASK_INDEX.md`
  - `docs/AI/SESSION_STATE.md`
  - `docs/AI/tasks/TASK-004.md`
- 可新建：
  - `src/binary/manifest.ts`
  - `src/binary/downloader.ts`
  - `src/binary/manager.ts`
  - `src/binary/index.ts`
  - `tests/unit/binary-manager.test.ts`

## Dependencies
- `TASK-003`（`DONE`）：共享类型、错误类（`BinaryDownloadError`、`ChecksumMismatchError`、`UnsupportedPlatformError`）、平台检测与缓存路径就绪。

## Inputs and Outputs
- 输入：`options`（`binaryPath`、`cacheDir`、`autoDownload`、`downloadBaseUrl`、`fetch`、`logger`）及可选 `{ force, signal }`。
- 输出：`BinaryInfo`（`version`、`target`、`path`、`sha256`、`source`: `"override" | "cache" | "downloaded"`）。
- 边界情况：
  - `binaryPath` 指定但文件不存在或不可执行时抛出 `InvalidConfigError`。
  - 下载 URL 在非显式 `localhost`/`127.0.0.1` 测试场景下强制 `https:` 协议。
  - GitHub Release 下载允许正常 `302` 重定向到 CDN（注意：仅下载器允许 HTTPS 重定向，Search API 仍使用 `redirect: "manual"`），且重定向后目标仍须为 `https:`。
  - 下载中断、`AbortSignal` 取消或 SHA256 不匹配时必须清理 `.tmp-*` 临时文件并释放锁。
  - 并发锁需处理陈旧锁（stale lock）回收（记录 PID 与时间戳，超阈值或 PID 已退出则安全抢占），避免上次进程崩溃后永久卡死。
  - 缓存文件若被损坏或版本/哈希元数据不一致，自动重新下载（`autoDownload: true`）。
  - 企业/受限代理环境中 Node.js `fetch` 默认未必自动读取 `HTTP_PROXY`/`HTTPS_PROXY`（需提示设置 `NODE_USE_ENV_PROXY=1`、`WEBAGENT_BINARY_PATH` 或改用 `mode: "remote"`）。

## Acceptance Criteria
- [ ] `src/binary/manifest.ts` 中 6 个目标的 `sha256` 与上游 `RustXNG` `v1.5.0` `release-manifest.json` 逐字符一致。
- [ ] 缓存命中时不发起网络请求；`force: true` 时重新下载并覆盖。
- [ ] SHA256 校验失败抛出 `ChecksumMismatchError` 且不留下半成品或覆盖已有健康缓存。
- [ ] 并发调用 `ensureBinary()` 不会破坏目标文件或产生部分写入。
- [ ] `autoDownload: false` 且无缓存时抛出明确错误提示运行 `webagent-kit install` 或设置 `WEBAGENT_BINARY_PATH`。
- [ ] `pnpm run typecheck && pnpm run build && pnpm test` 全部通过（全离线测试）。

## Verification Commands
- 运行目录：仓库根目录
  - `pnpm run typecheck && pnpm run build && pnpm test`（预期 exit code `0`）

## Risks and Assumptions
- Windows 文件重命名覆盖已存在文件或正被占用的 `.exe` 时可能抛出 `EPERM`/`EBUSY`；需避免在进程运行期覆写同路径二进制并在错误消息中清晰提示。
- `manifest.ts` 固定 `v1.5.0` 校验和；上游发布新版本后通过独立任务更新 manifest 并回归验证。

## Status
DONE
