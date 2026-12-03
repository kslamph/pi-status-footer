/**
 * Layout unit tests: the distributed line layout and line-2 fitting rules.
 *
 * Line 2 = folder/git group + model segment. The model id is shortened from
 * the left (with an ellipsis) before the whole git group is dropped; the
 * provider and thinking level are never truncated. Below MIN_FIT_WIDTH the
 * line is rendered in full and allowed to overflow.
 *
 * Run: node --experimental-strip-types test-layout.ts
 */
import assert from "node:assert";
import {
	ICONS,
	distributeGroups,
	fitSecondLine,
	formatDoneAt,
	measureWidth,
	shortenModelId,
} from "./stats-footer.ts";

// --- shortenModelId -------------------------------------------------------

assert.strictEqual(
	shortenModelId("abcdefghij", 100),
	"abcdefghij",
	"fits → unchanged",
);
assert.strictEqual(shortenModelId("abcdefghij", 0), "", "zero budget → empty");
assert.strictEqual(
	shortenModelId("abcdefghij", -5),
	"",
	"negative budget → empty",
);
const truncated = shortenModelId("abcdefghij", 5);
assert.ok(truncated.startsWith("…"), `ellipsis prefix: ${truncated}`);
assert.ok(truncated.endsWith("j"), `keeps trailing chars: ${truncated}`);
assert.ok(
	measureWidth(truncated) <= 5,
	`respects budget: ${truncated} (${measureWidth(truncated)})`,
);

// --- fitSecondLine --------------------------------------------------------

const gitGroup = `${ICONS.folder} my-very-long-project-name ▸  main +123 -45`;
const base = {
	gitGroup,
	modelPrefix: `${ICONS.model} `,
	provider: "openai",
	modelId: "ry-very-long-modelid-4o",
	modelSuffix: ` ${ICONS.thinking} medium`,
	separator: "  ",
};
const fullModel = `${ICONS.model} openai/ry-very-long-modelid-4o ${ICONS.thinking} medium`;
const full = `${gitGroup}  ${fullModel}`;
const minModel = `${ICONS.model} openai/ ${ICONS.thinking} medium`;
const Wfull = measureWidth(full);
const Wmin = measureWidth(`${gitGroup}  ${minModel}`);

// Generous width: nothing is touched.
const wide = fitSecondLine(base, Wfull + 1);
assert.strictEqual(wide, full, `wide width keeps the full line: ${wide}`);

// One column short: git stays, the id loses leading chars behind an ellipsis,
// while provider and thinking level remain intact.
const short = fitSecondLine(base, Wfull);
assert.ok(short.includes(ICONS.folder), `git kept while the id can shrink: ${short}`);
assert.ok(short.includes("openai/"), `provider fully kept: ${short}`);
assert.ok(short.includes("…"), `ellipsis marks the cut: ${short}`);
assert.ok(short.includes(`${ICONS.thinking} medium`), `thinking fully kept: ${short}`);
assert.ok(
	!short.includes("ry-very-long-modelid-4o"),
	`full model id removed: ${short}`,
);
assert.ok(short.endsWith(`4o ${ICONS.thinking} medium`), `id tail preserved: ${short}`);
assert.ok(measureWidth(short) <= Wfull - 1, `fits the budget: ${short}`);

// Too narrow for git + even a bare `provider/`: the whole folder group is
// dropped, but provider and thinking level still show.
const narrow = fitSecondLine(base, 50);
assert.ok(!narrow.includes(ICONS.folder), `git group dropped: ${narrow}`);
assert.ok(narrow.includes("openai/"), `provider still shown: ${narrow}`);
assert.ok(narrow.includes(`${ICONS.thinking} medium`), `thinking still shown: ${narrow}`);

// Below MIN_FIT_WIDTH: render everything and let the TUI clip.
const tiny = fitSecondLine(base, 40);
assert.strictEqual(tiny, full, `below MIN_FIT_WIDTH renders in full: ${tiny}`);

// No model selected: no dangling provider slash.
const noModel = fitSecondLine(
	{ ...base, provider: "", modelId: "no-model", modelSuffix: ` ${ICONS.thinking} off` },
	80,
);
assert.ok(noModel.includes(`${ICONS.model} no-model ${ICONS.thinking} off`), `no slash: ${noModel}`);
assert.ok(!noModel.includes("//"), `no double slash: ${noModel}`);


// --- formatDoneAt ---------------------------------------------------------

// Local wall clock, 24-hour, second precision: the line-1 "done at" value.
assert.strictEqual(
	formatDoneAt(new Date(2025, 0, 2, 8, 3, 4)),
	"08:03:04",
	"24-hour, zero-padded",
);
assert.strictEqual(
	formatDoneAt(new Date(2025, 0, 2, 8, 3, 4).getTime()),
	"08:03:04",
	"accepts epoch milliseconds, which is what the footer stores",
);
assert.strictEqual(formatDoneAt(new Date(2025, 11, 31, 23, 59, 59)), "23:59:59", "end of day");
assert.match(formatDoneAt(), /^\d{2}:\d{2}:\d{2}$/, "defaults to now");

// --- distributeGroups -----------------------------------------------------

const groups = (left: string, center: string, right: string) => [
	{ text: left, align: "left" as const },
	{ text: center, align: "center" as const },
	{ text: right, align: "right" as const },
];

const spread = distributeGroups(groups("usage", "cost", "timers"), 60, "  ");
assert.ok(spread, "three groups fit at 60 columns");
assert.ok(spread!.startsWith("usage"), `left group starts the line: ${spread}`);
assert.ok(spread!.endsWith("timers"), `right group ends the line: ${spread}`);
assert.strictEqual(measureWidth(spread!), 59, `spread uses width-1: ${measureWidth(spread!)}`);
const centerAt = spread!.indexOf("cost") + 2;
assert.ok(Math.abs(centerAt - 29.5) <= 1, `center group sits on the middle: ${spread}`);

// Centering yields to the right-hand group instead of overlapping it.
const lopsided = distributeGroups(groups("123456", "mid", "RIGHT-HAND-GROUP"), 40, "  ");
assert.ok(lopsided, `lopsided line still fits: ${lopsided}`);
assert.ok(
	lopsided!.indexOf("mid") + 3 <= lopsided!.indexOf("RIGHT-HAND-GROUP") - 1,
	`centered group never overlaps the right group: ${lopsided}`,
);

// Two groups (no git repo): folder left, model right, empty center dropped.
const pair = distributeGroups(
	[
		{ text: "folder", align: "left" },
		{ text: "", align: "center" },
		{ text: "model", align: "right" },
	],
	40,
	"  ",
);
assert.ok(pair, "empty groups are dropped, not padded");
assert.ok(pair!.startsWith("folder") && pair!.endsWith("model"), `two groups: ${pair}`);
assert.strictEqual(measureWidth(pair!), 39, `two groups use width-1: ${measureWidth(pair!)}`);

// Too narrow for the gaps: the caller falls back to a compact left-aligned flow.
assert.strictEqual(
	distributeGroups(groups("usage", "cost", "timers"), 18, "  "),
	null,
	"below the minimum the groups cannot be spread",
);
assert.strictEqual(distributeGroups([], 40, "  "), "", "no groups → empty line");

console.log("✓ shortenModelId: budget handling + trailing-char ellipsis");
console.log("✓ fitSecondLine: full line when it fits");
console.log("✓ fitSecondLine: id shortened from the left, provider/thinking kept");
console.log("✓ fitSecondLine: git group dropped only when the model can't share");
console.log("✓ fitSecondLine: below 50 columns renders in full");
console.log("✓ formatDoneAt: local 24-hour clock, Date or epoch input");
console.log("✓ distributeGroups: left/center/right spread, gaps, and narrow null");
