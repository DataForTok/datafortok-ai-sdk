import { generateText, isStepCount } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it, vi } from "vitest";
import { createDataForTokTools } from "../src/index.js";

// Runs the tools inside a real AI SDK agent loop: a mock model calls tiktokProfile, the tool calls
// a mocked DataForTok API, and the model gets the result back. Sample data, never real TikTok data.
const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

describe("generateText with DataForTok tools", () => {
  it("runs a tool call end to end and feeds the result to the model", async () => {
    const fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            id: "job_1",
            statusUrl: "https://api.datafortok.com/v1/jobs/job_1",
            scraper: "tiktok.profile",
            status: "succeeded",
            mode: "test",
            input: { username: "tiktok" },
            error: null,
            unavailable: null,
            resultCount: 1,
            creditsCharged: 0,
            createdAt: "2026-12-18T10:00:00.000Z",
            startedAt: null,
            finishedAt: "2026-12-18T10:00:01.000Z",
            cache: { hit: false, scrapedAt: null },
            resultsExpireAt: null,
            results: [{ username: "sunny.bakes", followers: 48210 }],
            nextCursor: null,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );

    const model = new MockLanguageModelV4({
      doGenerate: [
        {
          content: [
            {
              type: "tool-call",
              toolCallId: "call_1",
              toolName: "tiktokProfile",
              input: JSON.stringify({ username: "tiktok" }),
            },
          ],
          finishReason: { unified: "tool-calls", raw: "tool_calls" },
          usage,
          warnings: [],
        },
        {
          content: [{ type: "text", text: "The sample account has 48,210 followers." }],
          finishReason: { unified: "stop", raw: "stop" },
          usage,
          warnings: [],
        },
      ],
    });

    const result = await generateText({
      model,
      prompt: "How many followers does @tiktok have?",
      tools: createDataForTokTools({ apiKey: "sk_test_abc", fetch }),
      stopWhen: isStepCount(3),
    });

    expect(result.text).toBe("The sample account has 48,210 followers.");
    expect(fetch).toHaveBeenCalledTimes(1);
    const toolResults = result.steps.flatMap((step) => step.toolResults);
    expect(toolResults).toHaveLength(1);
    expect(toolResults[0]).toMatchObject({
      toolName: "tiktokProfile",
      output: { results: [{ username: "sunny.bakes", followers: 48210 }], creditsCharged: 0 },
    });
    // The tools advertise a JSON schema the model can call.
    const tools = model.doGenerateCalls[0]?.tools ?? [];
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["tiktokComments", "tiktokProfile", "tiktokProfileVideos", "tiktokSearch", "tiktokVideo"].sort(),
    );
  });
});
