// Run: DATAFORTOK_API_KEY=sk_test_... AI_GATEWAY_API_KEY=... npx tsx examples/profile.ts
// A sk_test_ key returns sample data in the live shape and costs nothing.
import { generateText, isStepCount } from "ai";
import { createDataForTokTools } from "@datafortok/ai-sdk";

const { text, steps } = await generateText({
  model: "openai/gpt-5-mini",
  prompt: "How many followers does the TikTok account @tiktok have, and is it verified?",
  tools: createDataForTokTools(),
  stopWhen: isStepCount(3),
});

console.log(text);
console.log(JSON.stringify(steps.flatMap((step) => step.toolResults), null, 2));
