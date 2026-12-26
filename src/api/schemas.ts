import { z } from "zod";

export const searchOptionsSchema = z.object({
  query: z.string().trim().min(1, "query must not be empty").max(2000),
  maxResults: z.number().int().min(1).max(200).optional(),
  page: z.number().int().min(1).max(1000).optional(),
  language: z.string().trim().min(1).max(32).optional(),
  locale: z.string().trim().min(1).max(32).optional(),
  categories: z.array(z.string().trim().min(1)).optional(),
  engines: z.array(z.string().trim().min(1)).optional(),
  safesearch: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
  timeRange: z.string().trim().min(1).max(32).optional(),
  includeDomains: z.array(z.string().trim().min(1)).optional(),
  excludeDomains: z.array(z.string().trim().min(1)).optional(),
  mode: z
    .enum(["hybrid", "local_first", "local_only", "external_only"])
    .optional(),
  explain: z.boolean().optional(),
  timeoutMs: z.number().int().positive().max(300_000).optional(),
});

export const rustxngSearchResultSchema = z
  .object({
    title: z.string().default(""),
    url: z.string(),
    content: z.string().optional(),
    engine: z.string().optional(),
    engines: z.array(z.string()).optional(),
    score: z.number().optional(),
    relevance_score: z.number().optional(),
    category: z.string().optional(),
    source_family: z.enum(["local", "hybrid", "external"]).optional(),
  })
  .passthrough();

export const rustxngSearchResponseSchema = z
  .object({
    query: z.string().optional(),
    results: z.array(rustxngSearchResultSchema).default([]),
    number_of_results: z.number().optional(),
    suggestions: z.array(z.string()).optional(),
    unresponsive_engines: z
      .array(
        z.union([
          z.tuple([z.string(), z.string()]),
          z.array(z.string()).min(1),
        ]),
      )
      .optional(),
    search_mode: z
      .enum(["hybrid", "local_first", "local_only", "external_only"])
      .optional(),
    fallback_used: z.boolean().optional(),
  })
  .passthrough();

export const rustxngReadyzSchema = z
  .object({
    ready: z.boolean().optional(),
    engines: z.number().optional(),
    local_index: z.boolean().optional(),
    reasons: z.array(z.string()).optional(),
  })
  .passthrough();

export const fetchFormatSchema = z.enum([
  "markdown",
  "links",
  "records",
  "raw",
  "chunks",
]);

export const fetchOptionsSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1, "url must not be empty")
    .max(4096)
    .refine(
      (value) => {
        try {
          const parsed = new URL(value);
          if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            return false;
          }
          if (parsed.username || parsed.password) {
            return false;
          }
          return true;
        } catch {
          return false;
        }
      },
      { message: "url must be a valid http(s) URL without embedded credentials" },
    ),
  formats: z.array(fetchFormatSchema).min(1).max(5).optional(),
  maxChars: z.number().int().min(0).max(200_000).optional(),
  timeoutMs: z.number().int().positive().max(300_000).optional(),
});

export const rustxngScrapeResponseSchema = z
  .object({
    url: z.string(),
    status: z.string().default("ok"),
    title: z.string().optional(),
    description: z.string().optional(),
    canonical: z.string().optional(),
    language: z.string().optional(),
    markdown: z.string().optional(),
    links: z.array(z.string()).optional(),
    records: z.array(z.unknown()).optional(),
    chunks: z.array(z.unknown()).optional(),
    raw: z.string().optional(),
    digest: z.string().optional(),
    truncated: z.boolean().optional(),
    fetched_at: z.string().optional(),
    elapsed_ms: z.number().optional(),
  })
  .passthrough();
