export interface CombinedAbortSignal {
  signal: AbortSignal;
  cleanup: () => void;
}

/**
 * Combines multiple AbortSignals without relying on AbortSignal.any() (Node 20.3+),
 * preserving full compatibility with engines.node >= 20.0.0.
 */
export function combineAbortSignals(
  signals: ReadonlyArray<AbortSignal | undefined>,
): CombinedAbortSignal {
  const active = signals.filter((s): s is AbortSignal => s !== undefined);
  const controller = new AbortController();

  if (active.length === 0) {
    return { signal: controller.signal, cleanup: () => {} };
  }

  for (const s of active) {
    if (s.aborted) {
      controller.abort(s.reason);
      return { signal: controller.signal, cleanup: () => {} };
    }
  }

  const listeners: Array<{ target: AbortSignal; handler: () => void }> = [];
  const cleanup = () => {
    for (const { target, handler } of listeners) {
      target.removeEventListener("abort", handler);
    }
    listeners.length = 0;
  };

  for (const s of active) {
    const handler = () => {
      cleanup();
      controller.abort(s.reason);
    };
    listeners.push({ target: s, handler });
    s.addEventListener("abort", handler, { once: true });
  }

  return { signal: controller.signal, cleanup };
}

export function createTimeoutSignal(timeoutMs: number): CombinedAbortSignal {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    const err = new Error(`Operation timed out after ${timeoutMs}ms`);
    err.name = "TimeoutError";
    controller.abort(err);
  }, timeoutMs);
  if (typeof timer.unref === "function") {
    timer.unref();
  }
  return {
    signal: controller.signal,
    cleanup: () => clearTimeout(timer),
  };
}
