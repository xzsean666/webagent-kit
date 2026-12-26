import type { SearchResult } from "../../types/index.js";

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid",
  "ref_src",
]);

/**
 * Engines in RustXNG's keyless `full` profile that frequently inject off-topic results
 * (art museums, geocoders, stock media, dictionaries) for general/technical queries.
 */
const LOW_SIGNAL_GENERAL_ENGINES = new Set([
  "artic",
  "photon",
  "openstreetmap",
  "dailymotion",
  "mixcloud",
  "openverse",
  "wikispecies",
  "wikicommons",
  "wiktionary",
]);

const QUERY_STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "of",
  "in",
  "on",
  "at",
  "to",
  "for",
  "by",
  "with",
  "and",
  "or",
  "is",
  "are",
  "was",
  "were",
  "what",
  "which",
  "how",
  "who",
  "when",
  "where",
  "why",
  "from",
  "as",
  "it",
  "its",
  "that",
  "this",
  "about",
]);

export function canonicalizeResultUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.hash = "";
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
      }
    }
    parsed.hostname = parsed.hostname.toLowerCase();
    const pathname =
      parsed.pathname.length > 1
        ? parsed.pathname.replace(/\/+$/, "")
        : parsed.pathname;
    parsed.pathname = pathname;
    return parsed.toString();
  } catch {
    return rawUrl.trim();
  }
}

function tokenizeQuery(query: string): {
  tokens: string[];
  versionTokens: string[];
  phrase: string;
} {
  const normalized = query.toLowerCase().trim();
  const rawParts = normalized.split(/[^\p{L}\p{N}._-]+/u).filter(Boolean);
  const tokens: string[] = [];
  const versionTokens: string[] = [];
  const seen = new Set<string>();

  for (const part of rawParts) {
    if (seen.has(part)) continue;
    const isVersionLike = /^\d+(?:\.\d+)*$/.test(part) || /^v\d+(?:\.\d+)*$/.test(part);
    if (isVersionLike) {
      seen.add(part);
      versionTokens.push(part);
      tokens.push(part);
      continue;
    }
    if (part.length < 2 || QUERY_STOPWORDS.has(part)) continue;
    seen.add(part);
    tokens.push(part);
  }

  return { tokens, versionTokens, phrase: normalized };
}

function isLowSignalOnly(engines: string[]): boolean {
  if (engines.length === 0) return false;
  return engines.every((e) => LOW_SIGNAL_GENERAL_ENGINES.has(e.toLowerCase()));
}

export interface RankSearchResultsOptions {
  /** Preserve exact backend order without re-ranking/noise demotion. Default: false. */
  preserveOrder?: boolean;
  /** Caller explicitly supplied `engines`, so do not demote those engines. Default: false. */
  explicitEngines?: boolean;
}

/**
 * Deduplicates canonical URLs, merges engine attributions, demotes obviously off-topic
 * keyless noise engines, and boosts exact query/version-token matches before slicing.
 */
export function rankAndDedupeResults(
  results: SearchResult[],
  query: string,
  options: RankSearchResultsOptions = {},
): SearchResult[] {
  if (results.length === 0) return [];

  const deduped = new Map<string, SearchResult>();
  for (const item of results) {
    const key = canonicalizeResultUrl(item.url);
    const existing = deduped.get(key);
    if (!existing) {
      deduped.set(key, {
        ...item,
        engines: [...item.engines],
      });
      continue;
    }

    const mergedEngines = Array.from(
      new Set([...existing.engines, ...item.engines]),
    );
    const betterContent =
      (item.content?.length ?? 0) > (existing.content?.length ?? 0)
        ? item.content
        : existing.content;
    const betterScore = Math.max(existing.score ?? 0, item.score ?? 0);
    deduped.set(key, {
      ...existing,
      content: betterContent,
      engines: mergedEngines,
      ...(betterScore > 0 ? { score: betterScore } : {}),
    });
  }

  const items = Array.from(deduped.values());
  if (options.preserveOrder || items.length <= 1) {
    return items;
  }

  const { tokens, versionTokens, phrase } = tokenizeQuery(query);
  const scored = items.map((item, idx) => {
    const titleLower = (item.title ?? "").toLowerCase();
    const urlLower = (item.url ?? "").toLowerCase();
    const contentLower = (item.content ?? "").toLowerCase();
    const combined = `${titleLower} ${urlLower} ${contentLower}`;

    let matchScore = 0;
    if (phrase.length >= 4 && combined.includes(phrase)) {
      matchScore += 3.5;
    }

    let matchedTokens = 0;
    for (const token of tokens) {
      if (titleLower.includes(token)) {
        matchScore += 2.2;
        matchedTokens++;
      } else if (urlLower.includes(token)) {
        matchScore += 1.5;
        matchedTokens++;
      } else if (contentLower.includes(token)) {
        matchScore += 1.0;
        matchedTokens++;
      }
    }

    // Strongly reward version/number matches (e.g. "5.8", "22", "v24") so release notes beat generic guides
    for (const ver of versionTokens) {
      const dashVer = ver.replace(/\./g, "-");
      if (
        titleLower.includes(ver) ||
        urlLower.includes(ver) ||
        urlLower.includes(dashVer)
      ) {
        matchScore += 4.0;
      } else if (contentLower.includes(ver)) {
        matchScore += 1.5;
      }
    }

    if (tokens.length > 0 && matchedTokens === tokens.length) {
      matchScore += 2.5;
    }

    // Multi-engine consensus bonus
    if (item.engines.length > 1) {
      matchScore += Math.min(2.0, (item.engines.length - 1) * 0.8);
    }

    // Small tie-breaker favoring backend rank and existing score
    const backendBonus =
      Math.max(0, 1.5 - idx * 0.05) + Math.min(1.5, (item.score ?? 0) * 0.25);

    const noisePenalty =
      !options.explicitEngines && isLowSignalOnly(item.engines) ? 6.0 : 0;

    return {
      item,
      idx,
      total: matchScore + backendBonus - noisePenalty,
    };
  });

  scored.sort((a, b) => b.total - a.total || a.idx - b.idx);
  return scored.map((entry) => entry.item);
}
