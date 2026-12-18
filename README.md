# @datafortok/ai-sdk

[DataForTok](https://datafortok.com) tools for the [Vercel AI SDK](https://ai-sdk.dev). The TikTok data API built for AI agents: public data only, no TikTok login, pay per result.

Give your model five tools that return public TikTok data as JSON:

| Tool | What it returns |
|---|---|
| `tiktokProfile` | Public profile of a TikTok user: name, bio, avatar and follower, like and video counts. |
| `tiktokVideo` | One public TikTok video or photo post by URL: caption, author, play, like, comment, share and save counts, duration, cover and media URLs, sound, hashtags, mentions and location. |
| `tiktokComments` | Top-level comments on a public TikTok video, in TikTok's order: text, author, likes, reply count and whether the creator liked it. |
| `tiktokSearch` | Public TikTok videos matching a keyword, in TikTok's search order, each with the same fields as a video detail. |
| `tiktokProfileVideos` | A TikTok user's most recent public videos: pinned videos first, then newest first, each with the same fields as a video detail. |

## Install

```bash
npm install @datafortok/ai-sdk ai zod
```

Works with AI SDK 6 and 7, zod 3.25+ or 4, Node 20.3+.

## Get an API key

Sign up at [datafortok.com/signup](https://datafortok.com/signup). Every account gets 400 free credits, enough for 100 profiles, once you confirm your email address; no card is needed. A free `sk_test_…` sandbox key returns sample data in the live shape and costs nothing.

```bash
export DATAFORTOK_API_KEY=sk_live_...
```

## Use it

All five tools, sharing one client:

```ts
import { generateText, isStepCount } from "ai";
import { createDataForTokTools } from "@datafortok/ai-sdk";

const { text } = await generateText({
  model: "openai/gpt-5-mini",
  prompt: "How many followers does the TikTok account @tiktok have, and is it verified?",
  tools: createDataForTokTools(), // reads DATAFORTOK_API_KEY
  stopWhen: isStepCount(3),
});

console.log(text);
```

Or pick single tools:

```ts
import { generateText, isStepCount } from "ai";
import { tiktokProfile, tiktokVideo } from "@datafortok/ai-sdk";

const { text } = await generateText({
  model: "openai/gpt-5-mini",
  prompt: "Summarise this TikTok video and its engagement: https://www.tiktok.com/@tiktok/video/<id>",
  tools: {
    tiktokProfile: tiktokProfile(),
    tiktokVideo: tiktokVideo(),
  },
  stopWhen: isStepCount(3),
});
```

The tools work the same in `streamText`, `ToolLoopAgent` and anywhere else the AI SDK takes a tool set.

## Options

Every factory takes the same options:

| Option | Default | |
|---|---|---|
| `apiKey` | `DATAFORTOK_API_KEY` | `sk_live_…`, or `sk_test_…` for sample data |
| `baseUrl` | `DATAFORTOK_BASE_URL`, else `https://api.datafortok.com` | |
| `client` | built from the above | an existing `DataForTok` from `@datafortok/client` |
| `fetch` | global `fetch` | for proxies, tests or instrumentation |
| `timeoutMs` | `120000` | how long a tool waits for its job |

The key is read when a tool first runs, so creating the tools never throws; a missing key makes the first call throw with a clear message.

## What a tool returns

```ts
{
  results: [...],        // one profile or video, or a page of comments or videos
  unavailable: null,     // or { reason: "not_found" | "private", message } when TikTok has no data
  nextCursor: null,      // list tools: pass as `cursor` for the next page
  creditsCharged: 4,
}
```

When the API refuses a call (for example `insufficient_credits` or `rate_limited`) or a job fails, the tool returns `{ error: { code, message } }` instead of throwing, so the model can tell the user what happened. A job still running after `timeoutMs` returns `{ error: { code: "job_timeout", jobId } }`; read it later with `@datafortok/client`'s `getJob`.

## Cost

4 credits per result, charged only when a job succeeds. Failed jobs cost nothing. Prices: [datafortok.com/pricing](https://datafortok.com/pricing).

## Links

- Docs: [datafortok.com/docs](https://datafortok.com/docs)
- TypeScript client this package builds on: [@datafortok/client](https://www.npmjs.com/package/@datafortok/client)
- Remote MCP server: `https://api.datafortok.com/mcp`
- Support: info@datafortok.com

MIT License. Copyright 2026 BSI OÜ.
