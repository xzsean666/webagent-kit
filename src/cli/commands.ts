import { BinaryManager } from "../binary/manager.js";
import { PINNED_RUSTXNG_VERSION } from "../binary/manifest.js";
import { WebAgentClient } from "../client/web-agent-client.js";
import { runMcpStdioServer } from "../adapters/mcp/server.js";
import { createStderrLogger } from "../utils/logger.js";
import { detectPlatformTarget, resolveCacheDir } from "../utils/platform.js";
import { resolveConfig } from "../utils/config.js";
import { CLI_USAGE_TEXT, CliUsageError, parseCliArgs } from "./args.js";

export interface RunCliOptions {
  argv?: string[];
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
  env?: NodeJS.ProcessEnv;
}

export async function runCli(options: RunCliOptions = {}): Promise<number> {
  const argv = options.argv ?? process.argv.slice(2);
  const env = options.env ?? process.env;
  const writeOut = options.stdout ?? ((text: string) => process.stdout.write(text));
  const writeErr = options.stderr ?? ((text: string) => process.stderr.write(text));

  let cmd;
  try {
    cmd = parseCliArgs(argv);
  } catch (err) {
    if (err instanceof CliUsageError) {
      writeErr(`Error: ${err.message}\n\n${CLI_USAGE_TEXT}`);
      return 2;
    }
    writeErr(`Error: ${(err as Error)?.message ?? String(err)}\n`);
    return 1;
  }

  try {
    if (cmd.kind === "help") {
      writeOut(CLI_USAGE_TEXT);
      return 0;
    }

    if (cmd.kind === "version") {
      writeOut(`webagent-kit ${__WEBAGENT_VERSION__} (rustxng ${PINNED_RUSTXNG_VERSION})\n`);
      return 0;
    }

    if (cmd.kind === "install") {
      const cfg = resolveConfig({}, env);
      const manager = new BinaryManager({
        binaryPath: cfg.binaryPath,
        cacheDir: cfg.cacheDir,
        autoDownload: true,
        downloadBaseUrl: cfg.downloadBaseUrl,
        logger: createStderrLogger("[webagent-kit]"),
      });
      const info = await manager.ensureBinary({ force: cmd.force });
      if (cmd.json) {
        writeOut(`${JSON.stringify(info, null, 2)}\n`);
      } else {
        writeOut(
          `Installed RustXNG ${info.version} (${info.target}) [${info.source}]: ${info.path}\n`,
        );
      }
      return 0;
    }

    if (cmd.kind === "status") {
      const cfg = resolveConfig(
        cmd.remote ? { mode: "remote", baseUrl: cmd.remote } : {},
        env,
      );
      const cacheDir = resolveCacheDir({ cacheDir: cfg.cacheDir, env });
      let target: string | null = null;
      let targetError: string | undefined;
      let binaryPath: string | null = null;
      let installed = false;
      let binarySource: string | undefined;
      let binaryVersion: string | undefined;

      try {
        target = detectPlatformTarget().target;
        const manager = new BinaryManager({
          binaryPath: cfg.binaryPath,
          cacheDir: cfg.cacheDir,
        });
        binaryPath = cfg.binaryPath ?? manager.getCachePath();
        const info = await manager.resolveInstalled();
        if (info) {
          installed = true;
          binarySource = info.source;
          binaryVersion = info.version;
          binaryPath = info.path;
        }
      } catch (err) {
        targetError = (err as Error)?.message ?? String(err);
      }

      let remoteHealth: unknown = undefined;
      if (cfg.mode === "remote" && cfg.baseUrl) {
        const client = new WebAgentClient({ mode: "remote", baseUrl: cfg.baseUrl });
        try {
          remoteHealth = await client.health();
        } finally {
          await client.close();
        }
      }

      const payload = {
        version: __WEBAGENT_VERSION__,
        pinnedRustxngVersion: PINNED_RUSTXNG_VERSION,
        mode: cfg.mode,
        profile: cfg.profile,
        platform: process.platform,
        arch: process.arch,
        target,
        ...(targetError ? { targetError } : {}),
        cacheDir,
        binaryPath,
        installed,
        ...(binarySource ? { binarySource } : {}),
        ...(binaryVersion ? { binaryVersion } : {}),
        ...(cfg.baseUrl ? { remoteUrl: cfg.baseUrl } : {}),
        ...(remoteHealth ? { remoteHealth } : {}),
      };

      if (cmd.json) {
        writeOut(`${JSON.stringify(payload, null, 2)}\n`);
      } else {
        writeOut(
          [
            `webagent-kit: ${payload.version} (pinned RustXNG ${payload.pinnedRustxngVersion})`,
            `mode:         ${payload.mode}`,
            `profile:      ${payload.profile}`,
            `target:       ${payload.target ?? `unsupported (${targetError})`}`,
            `cacheDir:     ${payload.cacheDir}`,
            `binary:       ${installed ? `installed (${binarySource}) ${binaryPath}` : `not installed (${binaryPath ?? "n/a"})`}`,
            ...(cfg.baseUrl ? [`remoteUrl:    ${cfg.baseUrl}`] : []),
          ].join("\n") + "\n",
        );
      }
      return 0;
    }

    if (cmd.kind === "search") {
      const client = new WebAgentClient({
        ...(cmd.remote ? { mode: "remote" as const, baseUrl: cmd.remote } : {}),
        ...(cmd.profile ? { profile: cmd.profile } : {}),
        logger: createStderrLogger("[webagent-kit]"),
      });
      const onSig = () => {
        void client.close().finally(() => process.exit(130));
      };
      process.once("SIGINT", onSig);
      process.once("SIGTERM", onSig);
      try {
        const res = await client.search({
          query: cmd.query,
          ...(cmd.maxResults !== undefined ? { maxResults: cmd.maxResults } : {}),
          ...(cmd.language !== undefined ? { language: cmd.language } : {}),
        });
        if (cmd.json) {
          writeOut(`${JSON.stringify(res, null, 2)}\n`);
        } else {
          if (res.results.length === 0) {
            writeOut(`No results for "${res.query}".\n`);
          } else {
            for (const [idx, item] of res.results.entries()) {
              writeOut(`${idx + 1}. ${item.title}\n   ${item.url}\n`);
              if (item.content) {
                writeOut(`   ${item.content.slice(0, 240)}\n`);
              }
            }
          }
        }
        return 0;
      } finally {
        process.off("SIGINT", onSig);
        process.off("SIGTERM", onSig);
        await client.close();
      }
    }

    if (cmd.kind === "fetch") {
      const client = new WebAgentClient({
        ...(cmd.remote ? { mode: "remote" as const, baseUrl: cmd.remote } : {}),
        ...(cmd.profile ? { profile: cmd.profile } : {}),
        logger: createStderrLogger("[webagent-kit]"),
      });
      const onSig = () => {
        void client.close().finally(() => process.exit(130));
      };
      process.once("SIGINT", onSig);
      process.once("SIGTERM", onSig);
      try {
        const res = await client.fetch({
          url: cmd.url,
          formats: ["markdown"],
          ...(cmd.maxChars !== undefined ? { maxChars: cmd.maxChars } : {}),
        });
        if (cmd.json) {
          writeOut(`${JSON.stringify(res, null, 2)}\n`);
        } else {
          if (res.title) writeOut(`# ${res.title}\n`);
          writeOut(`URL: ${res.url}\n\n${res.markdown ?? ""}\n`);
        }
        return 0;
      } finally {
        process.off("SIGINT", onSig);
        process.off("SIGTERM", onSig);
        await client.close();
      }
    }

    if (cmd.kind === "mcp") {
      const client = new WebAgentClient({
        ...(cmd.remote ? { mode: "remote" as const, baseUrl: cmd.remote } : {}),
        ...(cmd.profile ? { profile: cmd.profile } : {}),
        logger: createStderrLogger("[webagent-kit:mcp]"),
      });
      await runMcpStdioServer(client);
      return 0;
    }

    return 2;
  } catch (err) {
    writeErr(`Error: ${(err as Error)?.message ?? String(err)}\n`);
    return 1;
  }
}
