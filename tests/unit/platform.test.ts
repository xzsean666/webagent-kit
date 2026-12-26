import path from "node:path";
import { describe, expect, it } from "vitest";
import { detectPlatformTarget, resolveCacheDir } from "../../src/utils/platform.js";
import { UnsupportedPlatformError } from "../../src/utils/errors.js";

describe("detectPlatformTarget", () => {
  it("maps all 6 supported upstream RustXNG targets", () => {
    expect(
      detectPlatformTarget({ platform: "linux", arch: "x64", glibcVersionRuntime: "2.39" }).target,
    ).toBe("x86_64-unknown-linux-gnu");
    expect(
      detectPlatformTarget({
        platform: "linux",
        arch: "x64",
        glibcVersionRuntime: null,
        fileExists: (p) => p.includes("ld-musl-x86_64"),
      }).target,
    ).toBe("x86_64-unknown-linux-musl");
    const linuxArm = detectPlatformTarget({
      platform: "linux",
      arch: "arm64",
      glibcVersionRuntime: "2.39",
    });
    expect(linuxArm.target).toBe("aarch64-unknown-linux-gnu");
    expect(linuxArm.note).toContain("Ubuntu 24.04");
    expect(detectPlatformTarget({ platform: "darwin", arch: "arm64" }).target).toBe(
      "aarch64-apple-darwin",
    );
    expect(detectPlatformTarget({ platform: "darwin", arch: "x64" }).target).toBe(
      "x86_64-apple-darwin",
    );
    const win = detectPlatformTarget({ platform: "win32", arch: "x64" });
    expect(win.target).toBe("x86_64-pc-windows-msvc");
    expect(win.executableExtension).toBe(".exe");
    expect(win.isWindows).toBe(true);
  });

  it("throws UnsupportedPlatformError with helpful guidance for unsupported combos", () => {
    for (const opts of [
      { platform: "win32" as const, arch: "arm64" },
      { platform: "linux" as const, arch: "arm64", libc: "musl" as const },
      { platform: "linux" as const, arch: "ia32", libc: "glibc" as const },
    ]) {
      expect(() => detectPlatformTarget(opts)).toThrow(UnsupportedPlatformError);
    }
  });
});

describe("resolveCacheDir", () => {
  it("respects explicit cacheDir and WEBAGENT_CACHE_DIR", () => {
    expect(resolveCacheDir({ cacheDir: "/tmp/my-cache", env: {} })).toBe(
      path.resolve("/tmp/my-cache"),
    );
    expect(resolveCacheDir({ env: { WEBAGENT_CACHE_DIR: "/tmp/env-cache" } })).toBe(
      path.resolve("/tmp/env-cache"),
    );
  });

  it("uses OS standard cache paths", () => {
    expect(
      resolveCacheDir({
        platform: "linux",
        env: { XDG_CACHE_HOME: "/xdg" },
        homedir: "/home/u",
      }),
    ).toBe(path.join("/xdg", "webagent-kit"));
    expect(
      resolveCacheDir({
        platform: "linux",
        env: {},
        homedir: "/home/u",
      }),
    ).toBe(path.join("/home/u", ".cache", "webagent-kit"));
    expect(
      resolveCacheDir({
        platform: "darwin",
        env: {},
        homedir: "/Users/u",
      }),
    ).toBe(path.join("/Users/u", "Library", "Caches", "webagent-kit"));
    expect(
      resolveCacheDir({
        platform: "win32",
        env: { LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local" },
        homedir: "C:\\Users\\u",
      }),
    ).toBe(path.join("C:\\Users\\u\\AppData\\Local", "webagent-kit"));
  });
});
