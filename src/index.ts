/**
 * DataForTok tools for the Vercel AI SDK.
 *
 * ```ts
 * import { generateText, isStepCount } from "ai";
 * import { createDataForTokTools } from "@datafortok/ai-sdk";
 *
 * const { text } = await generateText({
 *   model: "openai/gpt-5-mini",
 *   prompt: "How many followers does the TikTok account @tiktok have?",
 *   tools: createDataForTokTools(), // reads DATAFORTOK_API_KEY
 *   stopWhen: isStepCount(3),
 * });
 * ```
 */
import {
  DataForTok,
  DataForTokError,
  JobFailedError,
  JobTimeoutError,
  type ScraperName,
  type ScraperTypes,
} from "@datafortok/client";
import { tool, type Tool } from "ai";
import { z } from "zod";

/** The API's public base URL, used unless `baseUrl` or `DATAFORTOK_BASE_URL` says otherwise. */
export const DEFAULT_BASE_URL = "https://api.datafortok.com";

/** How long a tool waits for a job by default before it answers with the job id. */
export const DEFAULT_TIMEOUT_MS = 120_000;

export interface DataForTokToolOptions {
  /** Your API key (`sk_live_…`, or a free `sk_test_…` sandbox key). Default: `DATAFORTOK_API_KEY`. */
  apiKey?: string;
  /** The API's base URL. Default: `DATAFORTOK_BASE_URL`, else `https://api.datafortok.com`. */
  baseUrl?: string;
  /** A client to use instead of building one from `apiKey` and `baseUrl`. */
  client?: DataForTok;
  /** A `fetch` to use instead of the global one (tests, proxies, instrumentation). */
  fetch?: typeof globalThis.fetch;
  /** How long to wait for a job before answering with its id. Default 120 s. */
  timeoutMs?: number;
}

/** What every tool returns: the job's results, or why there are none. */
export interface DataForTokToolResult<Result = unknown> {
  /** The results: one profile or video, or a page of comments or videos. */
  results?: Result[];
  /** Set when TikTok had no data for the input (`not_found` or `private`). */
  unavailable?: { reason: string; message: string } | null;
  /** Pass as `cursor` to get the next page (list tools only). */
  nextCursor?: string | null;
  /** Credits the job cost. */
  creditsCharged?: number;
  /** Set when the request failed: the API's error code and message. */
  error?: { code: string; message: string; jobId?: string };
}

const limit = z
  .number()
  .int()
  .min(1)
  .max(100)
  .optional()
  .describe(
    "The most results to return, 1 to 100 (default 20). Each result is charged, so this also caps the cost.",
  );
const cursor = z
  .string()
  .optional()
  .describe("The previous page's nextCursor, to get the next page. Leave it out for the first page.");
const username = z
  .string()
  .min(1)
  .describe(
    "TikTok username, or the profile's URL (https://www.tiktok.com/@name); case-insensitive, a leading @ is ignored.",
  );
const videoUrl = z
  .string()
  .min(1)
  .describe(
    "The video: its URL (https://www.tiktok.com/@user/video/<id>), a short share link (vm.tiktok.com, vt.tiktok.com, tiktok.com/t/), or its numeric id.",
  );
const after = (what: string) =>
  z
    .string()
    .optional()
    .describe(
      `Only ${what} after this time (ISO 8601, e.g. 2026-11-01T00:00:00Z); only those are returned and charged.`,
    );

type Page = { limit?: number | undefined; cursor?: string | undefined };

/** What the model passes to each tool: the API's request bodies, without the webhook option. */
export interface DataForTokToolInputs {
  tiktokProfile: { username: string };
  tiktokVideo: { url: string };
  tiktokComments: { url: string; postedAfter?: string | undefined } & Page;
  tiktokSearch: { keyword: string; publishedAfter?: string | undefined } & Page;
  tiktokProfileVideos: { username: string; publishedAfter?: string | undefined } & Page;
}

/** Input schemas of the five tools, matching the API's request bodies. */
export const schemas: { readonly [K in ScraperName]: z.ZodType<DataForTokToolInputs[K]> } = {
  tiktokProfile: z.object({ username }),
  tiktokVideo: z.object({ url: videoUrl }),
  tiktokComments: z.object({ url: videoUrl, limit, cursor, postedAfter: after("comments posted") }),
  tiktokSearch: z.object({
    keyword: z
      .string()
      .min(1)
      .max(100)
      .describe("What to search for, as typed into TikTok's search box (1 to 100 characters)."),
    limit,
    cursor,
    publishedAfter: after("videos published"),
  }),
  tiktokProfileVideos: z.object({ username, limit, cursor, publishedAfter: after("videos published") }),
};

const COST =
  " Costs 4 credits per result, charged only when the job succeeds; free with a sk_test_ sandbox key, which returns sample data.";

/** Tool descriptions, the same as the API catalog's. */
export const descriptions: Record<ScraperName, string> = {
  tiktokProfile:
    "Public profile of a TikTok user: name, bio, avatar and follower, like and video counts." + COST,
  tiktokVideo:
    "One public TikTok video or photo post by URL: caption, author, play, like, comment, share and save counts, duration, cover and media URLs, sound, hashtags, mentions and location." +
    COST,
  tiktokComments:
    "Top-level comments on a public TikTok video, in TikTok's order: text, author, likes, reply count and whether the creator liked it." +
    COST,
  tiktokSearch:
    "Public TikTok videos matching a keyword, in TikTok's search order, each with the same fields as a video detail." +
    COST,
  tiktokProfileVideos:
    "A TikTok user's most recent public videos: pinned videos first, then newest first, each with the same fields as a video detail." +
    COST,
};

function env(name: string): string | undefined {
  return typeof process === "undefined" ? undefined : process.env[name] || undefined;
}

/**
 * Returns a function that builds the client on first use, so importing and creating the tools
 * never throws when the key is missing; the first call does, with a clear message.
 */
function lazyClient(options: DataForTokToolOptions): () => DataForTok {
  let client = options.client;
  return () => {
    if (client) return client;
    const apiKey = options.apiKey ?? env("DATAFORTOK_API_KEY");
    if (!apiKey) {
      throw new Error(
        "DataForTok API key missing: pass { apiKey } or set DATAFORTOK_API_KEY (get one at https://datafortok.com/signup).",
      );
    }
    client = new DataForTok({
      apiKey,
      baseUrl: options.baseUrl ?? env("DATAFORTOK_BASE_URL") ?? DEFAULT_BASE_URL,
      ...(options.fetch ? { fetch: options.fetch } : {}),
    });
    return client;
  };
}

/** Drops undefined fields so the API's strict schema sees only what the model sent. */
function compact<T extends object>(input: T): T {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) as T;
}

async function runScraper<K extends ScraperName>(
  getClient: () => DataForTok,
  scraper: K,
  input: DataForTokToolInputs[K],
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<DataForTokToolResult> {
  try {
    const job = await getClient().run(scraper, compact(input) as ScraperTypes[K]["request"], {
      timeoutMs,
      ...(signal ? { signal } : {}),
    });
    return {
      results: job.results ?? [],
      unavailable: job.unavailable,
      nextCursor: job.nextCursor,
      creditsCharged: job.creditsCharged,
    };
  } catch (error) {
    if (error instanceof DataForTokError || error instanceof JobFailedError) {
      return { error: { code: error.code, message: error.message } };
    }
    if (error instanceof JobTimeoutError) {
      return { error: { code: "job_timeout", message: error.message, jobId: error.jobId } };
    }
    throw error;
  }
}

/** An AI SDK tool that runs one DataForTok scraper. */
export type DataForTokTool<K extends ScraperName = ScraperName> = Tool<
  DataForTokToolInputs[K],
  DataForTokToolResult
>;

/** The tool set `createDataForTokTools` returns. */
export type DataForTokTools = { [K in ScraperName]: DataForTokTool<K> };

function scraperTool<K extends ScraperName>(
  scraper: K,
  getClient: () => DataForTok,
  timeoutMs: number,
): DataForTokTool<K> {
  const inputSchema = schemas[scraper] as z.ZodType<DataForTokToolInputs[K]>;
  return tool({
    description: descriptions[scraper],
    inputSchema,
    execute: (input: DataForTokToolInputs[K], { abortSignal }) =>
      runScraper(getClient, scraper, input, timeoutMs, abortSignal),
  });
}

const single =
  <K extends ScraperName>(scraper: K) =>
  (options: DataForTokToolOptions = {}): DataForTokTool<K> =>
    scraperTool(scraper, lazyClient(options), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

/** TikTok profile by username or profile URL. */
export const tiktokProfile = single("tiktokProfile");
/** One TikTok video or photo post by URL, short link or id. */
export const tiktokVideo = single("tiktokVideo");
/** Comments on a TikTok video, a page at a time. */
export const tiktokComments = single("tiktokComments");
/** TikTok videos matching a keyword, a page at a time. */
export const tiktokSearch = single("tiktokSearch");
/** A TikTok user's recent videos, a page at a time. */
export const tiktokProfileVideos = single("tiktokProfileVideos");

/**
 * All five DataForTok tools as one AI SDK tool set, sharing one client:
 * `tiktokProfile`, `tiktokVideo`, `tiktokComments`, `tiktokSearch`, `tiktokProfileVideos`.
 */
export function createDataForTokTools(options: DataForTokToolOptions = {}): DataForTokTools {
  const getClient = lazyClient(options);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return {
    tiktokProfile: scraperTool("tiktokProfile", getClient, timeoutMs),
    tiktokVideo: scraperTool("tiktokVideo", getClient, timeoutMs),
    tiktokComments: scraperTool("tiktokComments", getClient, timeoutMs),
    tiktokSearch: scraperTool("tiktokSearch", getClient, timeoutMs),
    tiktokProfileVideos: scraperTool("tiktokProfileVideos", getClient, timeoutMs),
  };
}

export { DataForTok, DataForTokError } from "@datafortok/client";
