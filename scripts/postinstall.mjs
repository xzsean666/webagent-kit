#!/usr/bin/env node
/**
 * Optional, strictly non-blocking postinstall hook for webagent-kit.
 *
 * Opt-in only: does nothing unless WEBAGENT_DOWNLOAD_ON_INSTALL === "1"
 * and WEBAGENT_SKIP_DOWNLOAD !== "1". Never exits non-zero so `pnpm add`
 * and offline CI installs are never broken.
 */

if (
  process.env.WEBAGENT_DOWNLOAD_ON_INSTALL !== "1" ||
  process.env.WEBAGENT_SKIP_DOWNLOAD === "1"
) {
  process.exit(0);
}

try {
  const { BinaryManager, resolveConfig } = await import("../dist/index.js");
  const cfg = resolveConfig();
  const manager = new BinaryManager({
    binaryPath: cfg.binaryPath,
    cacheDir: cfg.cacheDir,
    autoDownload: true,
    downloadBaseUrl: cfg.downloadBaseUrl,
  });
  const info = await manager.ensureBinary();
  process.stderr.write(
    `[webagent-kit] RustXNG binary ready (${info.version} / ${info.target}, ${info.source}).\n`,
  );
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(
    `[webagent-kit] Optional postinstall binary download skipped: ${message}\n`,
  );
}

process.exit(0);
