/**
 * Done-at segment: the wall-clock completion time on line 1.
 *
 * It appears when a run settles, stays frozen until the next run starts, is
 * absent for an aborted run, and is absent before the session's first run —
 * the same rules pi-done-at's notification follows, but rendered in the footer
 * instead of as a transient toast.
 *
 * Run: node --experimental-strip-types test-done-at.ts
 */
import assert from "node:assert";
import { visibleWidth } from "@earendil-works/pi-tui";
import statsFooter, { ICONS, measureWidth } from "./stats-footer.ts";

type Handler = (event: any, ctx?: any) => void;
const handlers = new Map<string, Handler[]>();
const pi = {
	on(name: string, fn: Handler) {
		if (!handlers.has(name)) handlers.set(name, []);
		handlers.get(name)!.push(fn);
	},
};

const tui = { requestRender() {} };
const theme = { fg(_color: string, text: string) { return text; } };
const footerData = {
	onBranchChange() { return () => {}; },
	getGitBranch() { return "main"; },
	getExtensionStatuses() { return new Map<string, string>(); },
};

let renderFn: ((width: number) => string[]) | null = null;
const ctx = {
	mode: "tui",
	cwd: process.cwd(),
	hasUI: true,
	sessionManager: { getEntries: () => [] as any[] },
	getContextUsage() { return { percent: 5, contextWindow: 200_000 }; },
	model: { provider: "test", id: "test-model", contextWindow: 200_000 },
	thinkingLevel: "medium",
	ui: {
		setFooter(fn: any) {
			const result = fn(tui, theme, footerData);
			renderFn = (width: number) => result.render(width);
		},
	},
};

statsFooter(pi as any);
const emit = (name: string, event: any = {}) => {
	for (const fn of handlers.get(name) ?? []) fn(event, ctx);
};
const line1 = (width = 200) => renderFn!(width)[0]!;
const doneAt = (width = 200) => line1(width).match(/\d{2}:\d{2}:\d{2}/)?.[0] ?? null;

emit("session_start");
assert.ok(renderFn, "footer captured from setFooter");

// A fresh session has no completion time, and no dangling clock icon.
assert.strictEqual(doneAt(), null, `no completion time before the first run: ${line1()}`);
assert.ok(!line1().includes(ICONS.clock), `no clock icon before the first run: ${line1()}`);

// Nothing while a run is in flight.
emit("agent_start");
assert.strictEqual(doneAt(), null, `nothing while the run streams: ${line1()}`);

// Settling stamps the local wall clock.
emit("agent_settled", { aborted: false });
assert.ok(line1().includes(ICONS.clock), `clock icon once settled: ${line1()}`);
assert.match(doneAt() ?? "", /^\d{2}:\d{2}:\d{2}$/, `local clock time: ${line1()}`);
const stamp = doneAt();

// The value is a moment, not a running clock: later renders are unchanged.
emit("turn_end");
emit("thinking_level_select");
assert.strictEqual(doneAt(), stamp, `the time is frozen: ${line1()}`);

// The next run clears it; a settled aborted run leaves it cleared.
emit("agent_start");
assert.strictEqual(doneAt(), null, `cleared when the next run starts: ${line1()}`);
emit("agent_settled", { aborted: true });
assert.strictEqual(doneAt(), null, `an aborted run has no completion time: ${line1()}`);

// A later successful run brings it back.
emit("agent_start");
emit("agent_settled", { aborted: false });
assert.ok(doneAt() !== null, `a successful run restores the segment: ${line1()}`);

// It belongs to the centre slot: after the usage counters on the left, before
// the timers on the right, and never on line 2.
const ordered = line1();
assert.ok(ordered.includes("t/s"), `rate segment present: ${ordered}`);
assert.ok(
	ordered.indexOf("t/s") < ordered.indexOf(ICONS.clock),
	`completion follows the rate: ${ordered}`,
);
assert.ok(
	ordered.indexOf(ICONS.clock) < ordered.indexOf(ICONS.runTimer),
	`completion stays left of the timers: ${ordered}`,
);
assert.ok(!renderFn!(200)[1]!.includes(ICONS.clock), `clock stays on line 1: ${renderFn!(200)[1]}`);

// Centred: on a wide terminal the segment sits on the middle of the line, not
// right after the usage counters (which is where it used to drift). Both the
// extent and the position are measured in real terminal columns: the layout
// pads with `visibleWidth`, and the icons/arrows before the clock are single
// cells on screen even though the conservative maths counts them as two.
const clockStart = ordered.indexOf(ICONS.clock);
const leftWidth = visibleWidth(ordered.slice(0, clockStart));
const clockWidth = visibleWidth(`${ICONS.clock} 00:00:00`);
const clockCentre = leftWidth + clockWidth / 2;
assert.ok(
	Math.abs(clockCentre - 199 / 2) <= 1.5,
	`clock is centred (${String(clockCentre)}): ${ordered}`,
);

// Both data lines end on the same terminal column. This is the regression that
// made the timers sit left of the model id: padding was computed with the
// conservative (ambiguous-double-width) metric, so every line fell short of the
// right edge by the number of icons and arrows it happened to contain.
const [first, second] = renderFn!(200);
assert.strictEqual(
	visibleWidth(first!),
	visibleWidth(second!),
	`line 1 and line 2 end on the same column: ${String(visibleWidth(first!))} vs ${String(visibleWidth(second!))}`,
);

// The wide layout keeps the segment inside the terminal, and the narrow
// fallback clips rather than wrapping or throwing. "Inside" is real columns:
// the conservative metric deliberately over-counts the ambiguous glyphs, so it
// may exceed the width while the terminal-visible line still fits.
for (const width of [200, 160, 120, 100, 80, 60, 40]) {
	const lines = renderFn!(width);
	assert.ok(lines.length >= 2, `footer renders two lines at ${width}`);
	for (const line of lines) {
		assert.ok(
			visibleWidth(line) <= width,
			`line fits ${width} visible columns: ${String(visibleWidth(line))}`,
		);
	}
}

// Shutdown and restart reset the stamp.
emit("session_shutdown");
emit("session_start");
assert.strictEqual(doneAt(), null, `a new session starts clean: ${line1()}`);

console.log("✓ done-at: absent before the first run, present once a run settles");
console.log("✓ done-at: frozen until the next agent_start, cleared by an aborted run");
console.log("✓ done-at: centred on line 1, left of the timers");
console.log("✓ lines 1 and 2 end on the same terminal column");
console.log("✓ done-at: wide layout keeps it inside the width, narrow clips safely");
