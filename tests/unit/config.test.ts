import { describe, expect, it } from "vitest";
import {
  DEFAULT_HOST,
  DEFAULT_IDLE_TIMEOUT_SECONDS,
  DEFAULT_MAX_RESPONSE_BYTES,
  DEFAULT_PORT,
  DEFAULT_PROFILE,
  DEFAULT_REQUEST_TIMEOUT_MS,
  DEFAULT_SHUTDOWN_TIMEOUT_MS,
  DEFAULT_STARTUP_TIMEOUT_MS,
  buildLoopbackUrl,
  formatHostForUrl,
  isLoopbackHost,
  resolveConfig,
} from "../../src/utils/config.js";
import { InvalidConfigError } from "../../src/utils/errors.js";

describe("resolveConfig", () => {
  it("returns expected defaults when no options or env are supplied", () => {
    const cfg = resolveConfig({}, {});
    expect(cfg.mode).toBe("local");
    expect(cfg.host).toBe(DEFAULT_HOST);
    expect(cfg.port).toBe(DEFAULT_PORT);
    expect(cfg.profile).toBe(DEFAULT_PROFILE);
    expect(cfg.autoDownload).toBe(true);
    expect(cfg.idleTimeoutSeconds).toBe(DEFAULT_IDLE_TIMEOUT_SECONDS);
    expect(cfg.startupTimeoutMs).toBe(DEFAULT_STARTUP_TIMEOUT_MS);
    expect(cfg.shutdownTimeoutMs).toBe(DEFAULT_SHUTDOWN_TIMEOUT_MS);
    expect(cfg.defaultTimeoutMs).toBe(DEFAULT_REQUEST_TIMEOUT_MS);
    expect(cfg.maxResponseBytes).toBe(DEFAULT_MAX_RESPONSE_BYTES);
  });

  it("prioritizes explicit options > env vars > defaults", () => {
    const env = {
      WEBAGENT_MODE: "remote",
      WEBAGENT_REMOTE_URL: "https://search.example.com///",
      WEBAGENT_PROFILE: "standard",
      WEBAGENT_HOST: "localhost",
      WEBAGENT_PORT: "29483",
      WEBAGENT_IDLE_TIMEOUT: "60",
      WEBAGENT_AUTO_DOWNLOAD: "false",
      WEBAGENT_BINARY_PATH: "/custom/rustxng",
      WEBAGENT_CACHE_DIR: "/custom/cache",
      WEBAGENT_DOWNLOAD_BASE_URL: "https://mirror.example.com/",
    };

    const fromEnv = resolveConfig({}, env);
    expect(fromEnv.mode).toBe("remote");
    expect(fromEnv.baseUrl).toBe("https://search.example.com");
    expect(fromEnv.profile).toBe("standard");
    expect(fromEnv.host).toBe("localhost");
    expect(fromEnv.port).toBe(29483);
    expect(fromEnv.idleTimeoutSeconds).toBe(60);
    expect(fromEnv.autoDownload).toBe(false);
    expect(fromEnv.binaryPath).toBe("/custom/rustxng");
    expect(fromEnv.cacheDir).toBe("/custom/cache");
    expect(fromEnv.downloadBaseUrl).toBe("https://mirror.example.com");

    const overridden = resolveConfig(
      {
        mode: "local",
        baseUrl: "http://127.0.0.1:8080/",
        profile: "clean",
        port: 0,
        idleTimeoutSeconds: 0,
        autoDownload: true,
      },
      env,
    );
    expect(overridden.mode).toBe("local");
    expect(overridden.baseUrl).toBe("http://127.0.0.1:8080");
    expect(overridden.profile).toBe("clean");
    expect(overridden.port).toBe(0);
    expect(overridden.idleTimeoutSeconds).toBe(0);
    expect(overridden.autoDownload).toBe(true);
  });

  it("throws InvalidConfigError for invalid remote URL, mode, profile, port, or idle timeout", () => {
    expect(() => resolveConfig({ mode: "remote" }, {})).toThrow(InvalidConfigError);
    expect(() => resolveConfig({ mode: "remote", baseUrl: "ftp://example.com" }, {})).toThrow(
      InvalidConfigError,
    );
    expect(() => resolveConfig({ mode: "remote", baseUrl: "not-a-url" }, {})).toThrow(
      InvalidConfigError,
    );
    expect(() => resolveConfig({}, { WEBAGENT_MODE: "invalid" })).toThrow(InvalidConfigError);
    expect(() => resolveConfig({}, { WEBAGENT_PROFILE: "ultra" })).toThrow(InvalidConfigError);
    expect(() => resolveConfig({}, { WEBAGENT_PORT: "abc" })).toThrow(InvalidConfigError);
    expect(() => resolveConfig({}, { WEBAGENT_PORT: "70000" })).toThrow(InvalidConfigError);
    expect(() => resolveConfig({}, { WEBAGENT_IDLE_TIMEOUT: "-1" })).toThrow(InvalidConfigError);
    expect(() => resolveConfig({}, { WEBAGENT_AUTO_DOWNLOAD: "maybe" })).toThrow(
      InvalidConfigError,
    );
  });

  it("recognizes loopback hosts and formats IPv6 URLs with brackets", () => {
    expect(isLoopbackHost("127.0.0.1")).toBe(true);
    expect(isLoopbackHost("127.0.0.42")).toBe(true);
    expect(isLoopbackHost("localhost")).toBe(true);
    expect(isLoopbackHost("::1")).toBe(true);
    expect(isLoopbackHost("[::1]")).toBe(true);
    expect(isLoopbackHost("0.0.0.0")).toBe(false);
    expect(isLoopbackHost("192.168.1.1")).toBe(false);
    expect(formatHostForUrl("::1")).toBe("[::1]");
    expect(formatHostForUrl("[::1]")).toBe("[::1]");
    expect(buildLoopbackUrl("::1", 9000)).toBe("http://[::1]:9000");
  });
});
