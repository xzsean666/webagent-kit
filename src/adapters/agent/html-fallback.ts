import type { FetchResponse } from "../../types/index.js";
import { readBodyTextWithLimit } from "../../api/search-client.js";
import { combineAbortSignals, createTimeoutSignal } from "../../utils/abort.js";
import { InvalidSearchInputError, SearchRequestError, TimeoutError } from "../../utils/errors.js";

const MAX_FALLBACK_REDIRECTS = 3;
const MAX_FALLBACK_BYTES = 2 * 1024 * 1024; // 2 MiB
const DEFAULT_FALLBACK_TIMEOUT_MS = 12_000;

export function isProxyUnavailableScrapeError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /unavailable with (?:HTTP\/HTTPS proxy env vars configured|configured proxies)|destination validation requires direct connections/i.test(
    msg,
  );
}

function isPrivateOrBlockedHostname(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host === "metadata.google.internal" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    return true;
  }

  // IPv4 literal checks
  const ipv4 = host.split(".");
  if (ipv4.length === 4 && ipv4.every((p) => /^\d{1,3}$/.test(p))) {
    const nums = ipv4.map(Number);
    if (nums.some((n) => n < 0 || n > 255)) return true;
    const [a, b] = nums;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b! >= 16 && b! <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b! >= 64 && b! <= 127) return true; // CGNAT
    if (a! >= 224) return true; // multicast / reserved
  }

  // IPv6 literal checks
  if (host.includes(":")) {
    if (
      host === "::" ||
      host === "::1" ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("fe80:") ||
      host.startsWith("::ffff:127.") ||
      host.startsWith("::ffff:10.") ||
      host.startsWith("::ffff:192.168.") ||
      host.startsWith("::ffff:169.254.")
    ) {
      return true;
    }
  }

  return false;
}

function validateFallbackUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch (cause) {
    throw new InvalidSearchInputError(`Invalid fallback URL "${rawUrl}".`, { cause });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new InvalidSearchInputError(`Blocked non-http(s) URL "${rawUrl}".`);
  }
  if (parsed.username || parsed.password) {
    throw new InvalidSearchInputError(`Blocked URL with embedded credentials "${rawUrl}".`);
  }
  if (isPrivateOrBlockedHostname(parsed.hostname)) {
    throw new InvalidSearchInputError(
      `Blocked private or loopback host "${parsed.hostname}" in fallback fetch.`,
    );
  }
  return parsed;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : "";
    })
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function extractMeta(html: string, name: string): string | undefined {
  const re = new RegExp(
    `<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']+)["'][^>]*>`,
    "i",
  );
  const altRe = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]*(?:name|property)=["']${name}["'][^>]*>`,
    "i",
  );
  const match = html.match(re) ?? html.match(altRe);
  const raw = match?.[1]?.trim();
  return raw ? decodeHtmlEntities(raw) : undefined;
}

export function extractReadableMarkdownFromHtml(html: string): {
  title?: string;
  description?: string;
  language?: string;
  markdown: string;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1]
    ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, " ").trim())
    : undefined;
  const description =
    extractMeta(html, "description") ?? extractMeta(html, "og:description");
  const langMatch = html.match(/<html[^>]+lang=["']([^"']+)["']/i);
  const language = langMatch?.[1]?.trim() || undefined;

  // Prefer <main> or <article> when available to cut navigation chrome
  const articleMatch =
    html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ??
    html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  let body = articleMatch?.[1] ?? html;

  // Strip noisy non-content elements
  body = body
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|noscript|svg|canvas|iframe|nav|footer|aside|form)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, (m) => (articleMatch ? m : ""));

  // Convert structural tags to lightweight Markdown
  body = body
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level: string, inner: string) => {
      return `\n\n${"#".repeat(Number(level))} ${inner}\n\n`;
    })
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, inner: string) => {
      const code = inner.replace(/<\/?code\b[^>]*>/gi, "");
      return `\n\n\`\`\`\n${code}\n\`\`\`\n\n`;
    })
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, "`$1`")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(p|div|section|tr|blockquote|ul|ol|table)\b[^>]*>/gi, "\n\n")
    .replace(/<\/?(td|th)\b[^>]*>/gi, " | ")
    .replace(/<[^>]+>/g, "");

  const markdown = decodeHtmlEntities(body)
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return {
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    ...(language ? { language } : {}),
    markdown,
  };
}

export interface FallbackFetchOptions {
  url: string;
  maxChars: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof globalThis.fetch;
}

/**
 * Zero-dependency HTML->Markdown fetch fallback used ONLY when RustXNG /scrape refuses
 * to run because HTTP/HTTPS proxy env vars are configured. Enforces strict URL, host,
 * redirect, timeout, and byte limits to remain safe.
 */
export async function fetchReadablePageFallback(
  options: FallbackFetchOptions,
): Promise<FetchResponse> {
  const startedAt = Date.now();
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FALLBACK_TIMEOUT_MS;
  const timeout = createTimeoutSignal(timeoutMs);
  const combined = combineAbortSignals([options.signal, timeout.signal]);

  try {
    let currentUrl = validateFallbackUrl(options.url).toString();
    let response: Response | undefined;

    for (let hop = 0; hop <= MAX_FALLBACK_REDIRECTS; hop++) {
      response = await fetchImpl(currentUrl, {
        method: "GET",
        redirect: "manual",
        headers: {
          Accept: "text/html,text/plain,text/markdown;q=0.9,*/*;q=0.5",
          "User-Agent": "webagent-kit/0.1 (+https://github.com/xzsean666/webagent-kit)",
        },
        signal: combined.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel().catch(() => {});
        if (!location) {
          throw new SearchRequestError(
            `Fallback fetch redirect HTTP ${response.status} missing Location header.`,
            { status: response.status, retryable: false },
          );
        }
        if (hop === MAX_FALLBACK_REDIRECTS) {
          throw new SearchRequestError(
            `Fallback fetch exceeded max redirects (${MAX_FALLBACK_REDIRECTS}).`,
            { status: response.status, retryable: false },
          );
        }
        currentUrl = validateFallbackUrl(new URL(location, currentUrl).toString()).toString();
        continue;
      }
      break;
    }

    if (!response) {
      throw new SearchRequestError("Fallback fetch produced no response.");
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new SearchRequestError(`Fallback fetch returned HTTP ${response.status}.`, {
        status: response.status,
        retryable: response.status === 429 || response.status >= 500,
      });
    }

    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    const rawText = await readBodyTextWithLimit(response, MAX_FALLBACK_BYTES);

    const extracted =
      contentType.includes("text/plain") || contentType.includes("text/markdown")
        ? { markdown: rawText.trim() }
        : extractReadableMarkdownFromHtml(rawText);

    const codePoints = Array.from(extracted.markdown);
    const truncated = codePoints.length > options.maxChars;
    const markdown = truncated
      ? `${codePoints.slice(0, Math.max(0, options.maxChars - 1)).join("")}…`
      : extracted.markdown;

    return {
      url: currentUrl,
      status: "ok",
      ...(extracted.title ? { title: extracted.title } : {}),
      ...(extracted.description ? { description: extracted.description } : {}),
      ...(extracted.language ? { language: extracted.language } : {}),
      markdown,
      truncated,
      elapsedMs: Date.now() - startedAt,
    };
  } catch (err) {
    if (
      err instanceof InvalidSearchInputError ||
      err instanceof SearchRequestError ||
      err instanceof TimeoutError
    ) {
      throw err;
    }
    if (timeout.signal.aborted) {
      throw new TimeoutError(`Fallback fetch timed out after ${timeoutMs}ms.`, { cause: err });
    }
    throw new SearchRequestError(
      `Fallback fetch failed for "${options.url}": ${(err as Error)?.message ?? String(err)}`,
      { cause: err, retryable: true },
    );
  } finally {
    combined.cleanup();
    timeout.cleanup();
  }
}
