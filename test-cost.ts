/**
 * Session usage totals: every usage-bearing entry is summed (assistant
 * messages, tool results, compaction/branch summaries and standalone `usage`
 * entries such as cache warming), and only the cache-read share feeds the
 * cache-hit rate.
 *
 * Cost is still summed from those entries, but the footer no longer renders a
 * spend segment — the totals are the source of the token counts the footer
 * shows, so the entry coverage is what these tests pin down.
 *
 * Run: node --experimental-strip-types test-cost.ts
 */
import assert from "node:assert";
import { calculateCacheHitRate, collectSessionStats } from "./stats-footer.ts";

const usageOf = (cost: number) => ({
	input: 100,
	output: 50,
	cacheRead: 1_000,
	cacheWrite: 0,
	totalTokens: 1_150,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: cost },
});
const messageEntry = (role: string, cost: number) => ({
	type: "message",
	message: { role, usage: usageOf(cost) },
});

const summed = collectSessionStats([
	messageEntry("assistant", 0.2),
	messageEntry("toolResult", 0.05),
	{ type: "compaction", usage: usageOf(0.01) },
	{ type: "branch_summary", usage: usageOf(0.02) },
	{ type: "message", message: { role: "user" } }, // no usage → ignored
] as any);
assert.strictEqual(
	summed.usage.cost,
	0.28,
	"cost summed across assistant/toolResult/compaction/branch_summary",
);
assert.strictEqual(summed.usage.input, 400, "input tokens summed over four entries");
assert.strictEqual(summed.usage.output, 200, "output tokens summed over four entries");
assert.strictEqual(summed.usage.cacheRead, 4_000, "cache-read tokens summed");

// Cache warming records its model calls as standalone `usage` entries — no
// assistant message, no tool result — so this is the only place those tokens
// can appear. Pi counts them in session totals, so the footer must too.
// Warming is almost pure cache-read (cacheWrite/input/output ~0), which is
// what makes it move the cache-hit rate rather than just the total.
const warmUsageOf = (cost: number, cacheRead = 50_000) => ({
	input: 0,
	output: 0,
	cacheRead,
	cacheWrite: 0,
	totalTokens: cacheRead,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: cost },
});

const warmed = collectSessionStats([
	{ type: "usage", kind: "cache_warm", provider: "anthropic", model: "m", usage: warmUsageOf(0.015) },
] as any);
assert.strictEqual(warmed.usage.cost, 0.015, "usage entries count toward session cost");
assert.strictEqual(warmed.usage.cacheRead, 50_000, "usage entries count toward cache-read tokens");

const withWarm = collectSessionStats([
	messageEntry("assistant", 0.2),
	{ type: "usage", kind: "cache_warm", usage: warmUsageOf(0.015) },
] as any);
assert.ok(
	Math.abs(withWarm.usage.cost - 0.215) < 1e-9,
	`warming adds to, not replaces, message cost (${withWarm.usage.cost})`,
);
assert.strictEqual(withWarm.usage.input, 100, "warming adds no input tokens");
assert.ok(
	calculateCacheHitRate(withWarm.usage) > calculateCacheHitRate(summed.usage),
	`warming feeds the cache-hit rate (${calculateCacheHitRate(summed.usage)}% → ${calculateCacheHitRate(withWarm.usage)}%)`,
);

// No prompt tokens at all → no rate rather than NaN or a division by zero.
assert.strictEqual(
	calculateCacheHitRate({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }),
	null,
	"empty usage → no cache-hit rate",
);

console.log("✓ collectSessionStats: cost/tokens summed across all usage-bearing entries");
console.log("✓ collectSessionStats: cache-warm usage entries counted (tokens, hit rate)");
console.log("✓ calculateCacheHitRate: null without prompt tokens");
