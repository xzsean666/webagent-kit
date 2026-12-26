import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { LibcFlavor, PlatformTarget } from "../types/index.js";
import { UnsupportedPlatformError } from "./errors.js";

export interface PlatformDetectOptions {
  platform?: NodeJS.Platform;
  arch?: string;
  libc?: LibcFlavor;
  glibcVersionRuntime?: string | null;
  fileExists?: (filePath: string) => boolean;
}

export interface CacheDirOptions {
  cacheDir?: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  homedir?: string;
}

const MUSL_LOADERS = [
  "/lib/ld-musl-x86_64.so.1",
  "/lib/ld-musl-aarch64.so.1",
  "/lib/ld-musl-armhf.so.1",
];

function readGlibcVersionRuntime(): string | undefined {
  try {
    const report = process.report?.getReport?.() as
      | { header?: { glibcVersionRuntime?: string } }
      | undefined;
    const version = report?.header?.glibcVersionRuntime;
    return typeof version === "string" && version.length > 0
      ? version
      : undefined;
  } catch {
    return undefined;
  }
}

export function detectLibc(options: PlatformDetectOptions = {}): LibcFlavor {
  const platform = options.platform ?? process.platform;
  if (platform !== "linux") {
    return "none";
  }
  if (options.libc !== undefined) {
    return options.libc;
  }

  const glibcVersion =
    options.glibcVersionRuntime !== undefined
      ? options.glibcVersionRuntime
      : readGlibcVersionRuntime();

  if (glibcVersion) {
    return "glibc";
  }

  const checkExists = options.fileExists ?? existsSync;
  for (const loader of MUSL_LOADERS) {
    if (checkExists(loader)) {
      return "musl";
    }
  }

  return "glibc";
}

export function detectPlatformTarget(
  options: PlatformDetectOptions = {},
): PlatformTarget {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const libc = detectLibc({ ...options, platform });

  if (platform === "linux" && arch === "x64" && libc === "glibc") {
    return {
      platform,
      arch,
      libc,
      target: "x86_64-unknown-linux-gnu",
      isWindows: false,
      executableExtension: "",
    };
  }
  if (platform === "linux" && arch === "x64" && libc === "musl") {
    return {
      platform,
      arch,
      libc,
      target: "x86_64-unknown-linux-musl",
      isWindows: false,
      executableExtension: "",
    };
  }
  if (platform === "linux" && arch === "arm64" && libc === "glibc") {
    return {
      platform,
      arch,
      libc,
      target: "aarch64-unknown-linux-gnu",
      isWindows: false,
      executableExtension: "",
      note: "Upstream aarch64-unknown-linux-gnu targets Ubuntu 24.04-level glibc; on older ARM64 distributions use mode: \"remote\" or a locally built WEBAGENT_BINARY_PATH.",
    };
  }
  if (platform === "darwin" && arch === "arm64") {
    return {
      platform,
      arch,
      libc: "none",
      target: "aarch64-apple-darwin",
      isWindows: false,
      executableExtension: "",
    };
  }
  if (platform === "darwin" && arch === "x64") {
    return {
      platform,
      arch,
      libc: "none",
      target: "x86_64-apple-darwin",
      isWindows: false,
      executableExtension: "",
    };
  }
  if (platform === "win32" && arch === "x64") {
    return {
      platform,
      arch,
      libc: "none",
      target: "x86_64-pc-windows-msvc",
      isWindows: true,
      executableExtension: ".exe",
    };
  }

  const label =
    platform === "linux" ? `${platform}/${arch} (${libc})` : `${platform}/${arch}`;
  throw new UnsupportedPlatformError(
    `No prebuilt RustXNG binary is available for platform ${label}. Use mode: "remote" (external RustXNG server) or provide a local binary via WEBAGENT_BINARY_PATH / options.binaryPath.`,
    { details: { platform, arch, libc } },
  );
}

export function resolveCacheDir(options: CacheDirOptions = {}): string {
  const env = options.env ?? process.env;
  const explicit = options.cacheDir?.trim() || env.WEBAGENT_CACHE_DIR?.trim();
  if (explicit) {
    return path.resolve(explicit);
  }

  const platform = options.platform ?? process.platform;
  const home = options.homedir ?? os.homedir();

  if (platform === "win32") {
    const localAppData =
      env.LOCALAPPDATA?.trim() || path.join(home, "AppData", "Local");
    return path.join(localAppData, "webagent-kit");
  }
  if (platform === "darwin") {
    return path.join(home, "Library", "Caches", "webagent-kit");
  }
  const xdg = env.XDG_CACHE_HOME?.trim() || path.join(home, ".cache");
  return path.join(xdg, "webagent-kit");
}
