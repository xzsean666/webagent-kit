import type { WebAgentLogger } from "../types/index.js";

export type LogLevel = "debug" | "info" | "warn" | "error";

export const noopLogger: WebAgentLogger = {};

export function createStderrLogger(prefix = "[webagent-kit]"): WebAgentLogger {
  const write = (level: LogLevel, message: string, meta?: Record<string, unknown>) => {
    const suffix = meta ? ` ${safeJsonStringify(meta)}` : "";
    process.stderr.write(`${prefix} [${level}] ${message}${suffix}\n`);
  };
  return {
    debug: (message, meta) => write("debug", message, meta),
    info: (message, meta) => write("info", message, meta),
    warn: (message, meta) => write("warn", message, meta),
    error: (message, meta) => write("error", message, meta),
  };
}

export function emitLog(
  logger: WebAgentLogger | undefined,
  level: LogLevel,
  message: string,
  meta?: Record<string, unknown>,
): void {
  const fn = logger?.[level];
  if (typeof fn === "function") {
    fn(message, meta);
  }
}

function safeJsonStringify(value: Record<string, unknown>): string {
  try {
    return JSON.stringify(value);
  } catch {
    return "[unserializable-meta]";
  }
}
