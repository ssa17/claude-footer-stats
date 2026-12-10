import { test } from "node:test";
import assert from "node:assert/strict";
import { render, human, duration, resetIn, visibleWidth, DEFAULTS, ITEMS } from "../src/render.mjs";

const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);
const env = { now: NOW, home: "/Users/you", getBranch: () => "main", totals: { input: 12_400, output: 5_400 } };
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");

const sample = () => ({
	model: { display_name: "Opus 5.5" },
	workspace: { current_dir: "/Users/you/workspace/my-app" },
	cost: { total_cost_usd: 0.4213, total_duration_ms: 840_000, total_api_duration_ms: 192_000 },
	context_window: { total_input_tokens: 76_000, total_output_tokens: 900, used_percentage: 40, context_window_size: 200_000 },
	rate_limits: {
		five_hour: { used_percentage: 23, resets_at: NOW / 1000 + 7_800 },
		seven_day: { used_percentage: 81.5, resets_at: NOW / 1000 + 300_000 },
	},
});

test("human formats token counts", () => {
	assert.equal(human(0), "0");
	assert.equal(human(950), "950");
	assert.equal(human(12_400), "12.4k");
	assert.equal(human(200_000), "200k");
	assert.equal(human(999_999), "1M");
	assert.equal(human(1_048_576), "1M");
	assert.equal(human(2_500_000), "2.5M");
	assert.equal(human(NaN), "0");
	assert.equal(human(undefined), "0");
});

test("duration formats m:ss and h:mm:ss", () => {
	assert.equal(duration(0), "0:00");
	assert.equal(duration(192), "3:12");
	assert.equal(duration(3_725), "1:02:05");
	assert.equal(duration(-5), "0:00");
});

test("resetIn accepts epoch seconds, epoch ms, and ISO strings", () => {
	assert.equal(resetIn(NOW / 1000 + 7_800, NOW), "2h10m");
	assert.equal(resetIn(NOW + 7_800_000, NOW), "2h10m");
	assert.equal(resetIn(new Date(NOW + 300_000_000).toISOString(), NOW), "3d11h");
	assert.equal(resetIn(NOW / 1000 + 2_100, NOW), "35m", "under an hour drops the 0h");
	assert.equal(resetIn(NOW / 1000 - 10, NOW), "", "past resets are hidden");
	assert.equal(resetIn(undefined, NOW), "");
	assert.equal(resetIn("not a date", NOW), "");
});

test("full render shows every segment in order", () => {
	const line = strip(render(sample(), DEFAULTS, env));
	assert.equal(
		line,
		"~/workspace/my-app (main) │ ↑12.4k ↓5.4k │ api 3:12 │ $0.42 ~$1.81/h │ ▄▄▄▄▁▁▁▁▁▁ 40% · 76k │ 5h 77% left ↻2h10m  7d 19% left ↻3d11h │ Opus 5.5",
	);
});

test("empty input still renders a stable line with placeholders", () => {
	const bare = { ...env, totals: null };
	const line = strip(render({}, DEFAULTS, bare));
	assert.equal(line, "↑— ↓— │ api 0:00 │ $0.00 │ ?");
	assert.equal(strip(render(null, DEFAULTS, bare)), line);
	assert.ok(strip(render({}, DEFAULTS, { ...env, totals: { input: 0, output: 0 } })).startsWith("↑0 ↓0"));
});

test("context and limits hide when Claude Code does not send them", () => {
	const input = sample();
	input.context_window = { used_percentage: null };
	delete input.rate_limits;
	const line = strip(render(input, DEFAULTS, env));
	assert.ok(!line.includes("▄") && !line.includes("▁"));
	assert.ok(!line.includes("left"));
});

test("burn rate needs at least a minute of session time", () => {
	const input = sample();
	input.cost.total_duration_ms = 30_000;
	assert.ok(!strip(render(input, DEFAULTS, env)).includes("/h"));
});

test("context bar color thresholds: plain, yellow >70, bold red >90", () => {
	const at = (pct) => {
		const input = sample();
		input.context_window.used_percentage = pct;
		return render(input, { ...DEFAULTS, limits: false }, env);
	};
	assert.ok(at(50).includes("▄▄▄▄▄▁▁▁▁▁ 50%") && !at(50).includes("m▄"));
	assert.ok(at(75).includes("\x1b[1;33m▄▄▄▄▄▄▄▄▁▁ 75%"));
	assert.ok(at(95).includes("\x1b[1;31m▄▄▄▄▄▄▄▄▄▄ 95%"));
	assert.ok(strip(at(140)).includes("100%"), "clamped to 100");
});

test("plan usage colors: green ≥30, yellow <30, bold red <10", () => {
	const left = (used) => {
		const input = sample();
		input.rate_limits = { five_hour: { used_percentage: used } };
		return render(input, DEFAULTS, env);
	};
	assert.ok(left(50).includes("\x1b[1;32m50% left"));
	assert.ok(left(80).includes("\x1b[1;33m20% left"));
	assert.ok(left(95).includes("\x1b[1;31m5% left"));
	assert.ok(strip(left(120)).includes("0% left"), "clamped to 0");
});

test("every item can be hidden independently", () => {
	const full = strip(render(sample(), DEFAULTS, env));
	const marks = {
		directory: "~/workspace",
		branch: "(main)",
		tokens: "↑12.4k",
		timer: "api 3:12",
		cost: "$0.42",
		burn: "/h",
		context: "40% · 76k",
		limits: "left",
		model: "Opus",
	};
	for (const item of ITEMS) {
		assert.ok(full.includes(marks[item]), `${item} visible by default`);
		const hidden = strip(render(sample(), { ...DEFAULTS, [item]: false }, env));
		assert.ok(!hidden.includes(marks[item]), `${item} hidden when false`);
	}
});

test("separator toggle and mono theme", () => {
	assert.ok(!render(sample(), { ...DEFAULTS, separator: false }, env).includes("│"));
	const mono = render(sample(), { ...DEFAULTS, theme: "mono" }, env);
	assert.ok(!mono.includes("\x1b["), "mono emits no escape codes");
	assert.equal(mono, strip(render(sample(), DEFAULTS, env)));
});

test("no dim or grey codes anywhere (readability)", () => {
	const line = render(sample(), DEFAULTS, env);
	assert.ok(!/\x1b\[(2|90)m/.test(line));
});

test("directory outside home stays absolute; no branch outside a repo", () => {
	const input = sample();
	input.workspace.current_dir = "/opt/project";
	const line = strip(render(input, DEFAULTS, { ...env, getBranch: () => "" }));
	assert.ok(line.startsWith("/opt/project │"));
	input.workspace.current_dir = "/Users/younger/x";
	assert.ok(strip(render(input, DEFAULTS, env)).startsWith("/Users/younger/x"), "home prefix must match a whole path segment");
});

test("falls back to cwd and model.id", () => {
	const line = strip(render({ cwd: "/Users/you/a", model: { id: "claude-opus-5-5" } }, DEFAULTS, env));
	assert.ok(line.startsWith("~/a (main)"));
	assert.ok(line.endsWith("claude-opus-5-5"));
});

test("non-numeric junk never produces NaN", () => {
	const line = strip(
		render(
			{ cost: { total_cost_usd: "x", total_api_duration_ms: null }, context_window: { total_input_tokens: "5", used_percentage: "40" } },
			DEFAULTS,
			{ ...env, totals: { input: "x", output: null } },
		),
	);
	assert.ok(!line.includes("NaN"));
});

test("no tokens-per-second anywhere (it can't be measured accurately)", () => {
	const line = strip(render(sample(), DEFAULTS, env));
	assert.ok(!line.includes("tok/s") && !line.includes("⚡"));
	assert.ok(!ITEMS.includes("rate"));
});

test("session tokens come from transcript totals, not the last response", () => {
	const input = sample();
	input.context_window.total_output_tokens = 10; // last response only: must be ignored
	assert.ok(strip(render(input, DEFAULTS, env)).includes("↓5.4k"));
});

test("context falls back to computing % from tokens / window size", () => {
	const input = sample();
	input.context_window = { total_input_tokens: 150_000, context_window_size: 200_000, used_percentage: null };
	assert.ok(strip(render(input, DEFAULTS, env)).includes("▄▄▄▄▄▄▄▄▁▁ 75% · 150k"));
});

test("spend limit shows percent left, dollars and reset", () => {
	const input = sample();
	input.rate_limits = { spend_limit: { used_percentage: 62.8, used_usd: 314.12, limit_usd: 500, resets_at: NOW / 1000 + 90_000 } };
	assert.ok(strip(render(input, DEFAULTS, env)).includes("spend 37% left ($314/$500) ↻1d1h"));
	input.rate_limits = { spend_limit: { used_percentage: 95 } };
	assert.ok(render(input, DEFAULTS, env).includes("\x1b[1;31m5% left"));
});

test("narrow terminals drop low-priority segments, never exceeding the width", () => {
	const full = render(sample(), DEFAULTS, env);
	assert.equal(render(sample(), DEFAULTS, { ...env, columns: 500 }), full, "wide terminal keeps everything");
	for (const columns of [140, 120, 100, 80, 60, 40]) {
		const line = render(sample(), DEFAULTS, { ...env, columns });
		assert.ok(visibleWidth(line) <= columns - 2 || !line.includes("│"), `fits in ${columns}: ${strip(line)}`);
	}
	const narrow = strip(render(sample(), DEFAULTS, { ...env, columns: 100 }));
	assert.ok(narrow.includes("left") && narrow.includes("$0.42"), "limits and cost survive longest");
	assert.ok(!narrow.includes("/h"), "burn rate goes first");
});

test("visibleWidth ignores ANSI and counts ⚡ as two columns", () => {
	assert.equal(visibleWidth("\x1b[1;33m⚡1\x1b[0m"), 3);
	assert.equal(visibleWidth("▄▁ │ ↻"), 6);
});

test("a 5h window Claude Code dropped after its reset shows as 100% left", () => {
	const input = sample();
	delete input.rate_limits.five_hour; // the real shape right after a reset
	const line = strip(render(input, DEFAULTS, env));
	assert.ok(line.includes("5h 100% left  7d 19% left ↻3d11h"), line);
	assert.ok(render(input, DEFAULTS, env).includes("\x1b[1;32m100% left"), "green");
});

test("a dropped 7d window likewise shows 100% left", () => {
	const input = sample();
	delete input.rate_limits.seven_day;
	assert.ok(strip(render(input, DEFAULTS, env)).includes("5h 77% left ↻2h10m  7d 100% left"));
});

test("0% used renders as 100% left with its reset", () => {
	const input = sample();
	input.rate_limits.five_hour.used_percentage = 0;
	assert.ok(strip(render(input, DEFAULTS, env)).includes("5h 100% left ↻2h10m"));
});

test("a window whose reset already passed shows 100% left, not the stale %", () => {
	const input = sample();
	input.rate_limits.five_hour = { used_percentage: 97, resets_at: NOW / 1000 - 60 };
	const line = strip(render(input, DEFAULTS, env));
	assert.ok(line.includes("5h 100% left  7d"), line);
	assert.ok(!line.includes("3% left"));
});

test("no plan windows at all (API key, session start) shows no limits, never invented ones", () => {
	const input = sample();
	input.rate_limits = {};
	assert.ok(!strip(render(input, DEFAULTS, env)).includes("left"));
	delete input.rate_limits;
	assert.ok(!strip(render(input, DEFAULTS, env)).includes("left"));
	input.rate_limits = { spend_limit: { used_percentage: 10 } };
	const line = strip(render(input, DEFAULTS, env));
	assert.ok(line.includes("spend 90% left") && !line.includes("5h") && !line.includes("7d"), "spend-only stays spend-only");
});

test("an expired spend limit shows 100% left without stale dollars", () => {
	const input = sample();
	input.rate_limits = { spend_limit: { used_percentage: 99, used_usd: 495, limit_usd: 500, resets_at: NOW / 1000 - 1 } };
	const line = strip(render(input, DEFAULTS, env));
	assert.ok(line.includes("spend 100% left") && !line.includes("$495"), line);
});
