import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createDataForTokTools,
  DEFAULT_BASE_URL,
  schemas,
  tiktokComments,
  tiktokProfile,
  tiktokVideo,
} from "../src/index.js";

// Sample data in the API's shape (the sandbox's made-up account), never real TikTok data.
const SAMPLE_PROFILE = {
  username: "sunny.bakes",
  nickname: "Sunny Bakes",
  followers: 48210,
  following: 312,
  likes: 1204833,
  videos: 186,
  verified: false,
  avatarUrl: "https://example.com/avatar.jpg",
  bio: "Small-batch bread",
  id: "7000000000000000001",
  private: false,
};

function job(overrides: Record<string, unknown> = {}) {
  return {
    id: "job_123",
    statusUrl: "https://api.datafortok.com/v1/jobs/job_123",
    scraper: "tiktok.profile",
    status: "succeeded",
    mode: "test",
    input: {},
    error: null,
    unavailable: null,
    resultCount: 1,
    creditsCharged: 4,
    createdAt: "2026-12-18T10:00:00.000Z",
    startedAt: "2026-12-18T10:00:00.100Z",
    finishedAt: "2026-12-18T10:00:02.000Z",
    cache: { hit: false, scrapedAt: null },
    resultsExpireAt: "2027-01-17T10:00:00.000Z",
    results: [SAMPLE_PROFILE],
    nextCursor: null,
    ...overrides,
  };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const callOptions = { toolCallId: "call_1", messages: [], context: undefined } as never;

type Exec = (input: unknown, options: never) => Promise<unknown>;
const exec = (t: { execute?: unknown }) => t.execute as Exec;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("tiktokProfile", () => {
  it("posts the username to /v1/tiktok/profile with wait=true and returns the trimmed job", async () => {
    const fetch = vi.fn(async () => jsonResponse(200, job()));
    const t = tiktokProfile({ apiKey: "sk_test_abc", fetch });

    const output = await exec(t)({ username: "tiktok" }, callOptions);

    expect(output).toEqual({
      results: [SAMPLE_PROFILE],
      unavailable: null,
      nextCursor: null,
      creditsCharged: 4,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [rawUrl, init] = fetch.mock.calls[0] as unknown as [string | URL, RequestInit];
    const url = String(rawUrl);
    expect(url.startsWith(`${DEFAULT_BASE_URL}/v1/tiktok/profile?`)).toBe(true);
    expect(url).toContain("wait=true");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ username: "tiktok" });
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer sk_test_abc");
  });

  it("reads DATAFORTOK_API_KEY and DATAFORTOK_BASE_URL", async () => {
    vi.stubEnv("DATAFORTOK_API_KEY", "sk_test_env");
    vi.stubEnv("DATAFORTOK_BASE_URL", "https://api.example.test");
    const fetch = vi.fn(async () => jsonResponse(200, job()));

    await exec(tiktokProfile({ fetch }))({ username: "tiktok" }, callOptions);

    const [rawUrl, init] = fetch.mock.calls[0] as unknown as [string | URL, RequestInit];
    const url = String(rawUrl);
    expect(url.startsWith("https://api.example.test/v1/tiktok/profile?")).toBe(true);
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer sk_test_env");
  });

  it("does not throw when created without a key, only when called", async () => {
    vi.stubEnv("DATAFORTOK_API_KEY", "");
    const t = tiktokProfile();
    await expect(exec(t)({ username: "tiktok" }, callOptions)).rejects.toThrow(/DATAFORTOK_API_KEY/);
  });

  it("returns the API's error code and message instead of throwing", async () => {
    const fetch = vi.fn(async () =>
      jsonResponse(402, {
        error: { code: "insufficient_credits", message: "Not enough credits.", requestId: "req_1" },
      }),
    );
    const output = await exec(tiktokProfile({ apiKey: "sk_live_x", fetch }))(
      { username: "tiktok" },
      callOptions,
    );
    expect(output).toEqual({ error: { code: "insufficient_credits", message: "Not enough credits." } });
  });

  it("passes on unavailable when TikTok has no data", async () => {
    const fetch = vi.fn(async () =>
      jsonResponse(
        200,
        job({
          results: [],
          resultCount: 0,
          unavailable: { reason: "not_found", message: "No such account." },
        }),
      ),
    );
    const output = await exec(tiktokProfile({ apiKey: "sk_test_abc", fetch }))(
      { username: "nobody.here" },
      callOptions,
    );
    expect(output).toMatchObject({ results: [], unavailable: { reason: "not_found" } });
  });

  it("returns a failed job's error code", async () => {
    const fetch = vi.fn(async () =>
      jsonResponse(
        200,
        job({ status: "failed", results: null, error: { code: "upstream_error", message: "TikTok did not answer." } }),
      ),
    );
    const output = await exec(tiktokProfile({ apiKey: "sk_test_abc", fetch }))(
      { username: "tiktok" },
      callOptions,
    );
    expect(output).toEqual({ error: { code: "upstream_error", message: "TikTok did not answer." } });
  });
});

describe("tiktokVideo", () => {
  it("posts the url to /v1/tiktok/video", async () => {
    const fetch = vi.fn(async () => jsonResponse(200, job({ scraper: "tiktok.video", results: [{ id: "1" }] })));
    const url = "https://www.tiktok.com/@tiktok/video/7000000000000000000";
    await exec(tiktokVideo({ apiKey: "sk_test_abc", fetch }))({ url }, callOptions);
    const [rawCalled, init] = fetch.mock.calls[0] as unknown as [string | URL, RequestInit];
    const called = String(rawCalled);
    expect(called).toContain("/v1/tiktok/video?");
    expect(JSON.parse(String(init.body))).toEqual({ url });
  });
});

describe("list tools", () => {
  it("send limit and cursor, drop fields the model left out, and return nextCursor", async () => {
    const fetch = vi.fn(async () => jsonResponse(200, job({ results: [], resultCount: 0, nextCursor: "c2" })));
    const output = await exec(tiktokComments({ apiKey: "sk_test_abc", fetch }))(
      { url: "7000000000000000000", limit: 10, cursor: "c1", postedAfter: undefined },
      callOptions,
    );
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ url: "7000000000000000000", limit: 10, cursor: "c1" });
    expect(output).toMatchObject({ nextCursor: "c2" });
  });

  it("validate limit between 1 and 100", () => {
    expect(schemas.tiktokSearch.safeParse({ keyword: "sourdough", limit: 101 }).success).toBe(false);
    expect(schemas.tiktokProfileVideos.safeParse({ username: "tiktok", limit: 0 }).success).toBe(false);
    expect(schemas.tiktokProfileVideos.safeParse({ username: "tiktok", limit: 20 }).success).toBe(true);
  });
});

describe("createDataForTokTools", () => {
  it("exposes the five tools with descriptions and shares one client", async () => {
    const fetch = vi.fn(async () => jsonResponse(200, job()));
    const tools = createDataForTokTools({ apiKey: "sk_test_abc", fetch });
    expect(Object.keys(tools)).toEqual([
      "tiktokProfile",
      "tiktokVideo",
      "tiktokComments",
      "tiktokSearch",
      "tiktokProfileVideos",
    ]);
    for (const t of Object.values(tools)) {
      expect(t.description).toMatch(/TikTok/);
      expect(t.description).not.toMatch(/beta|coming soon/i);
    }
    await exec(tools.tiktokProfile)({ username: "tiktok" }, callOptions);
    await exec(tools.tiktokSearch)({ keyword: "sourdough", limit: 5 }, callOptions);
    const paths = fetch.mock.calls.map((call) => new URL(String((call as unknown as [string | URL])[0])).pathname);
    expect(paths).toEqual(["/v1/tiktok/profile", "/v1/tiktok/search"]);
  });
});
