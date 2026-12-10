/**
 * Pure status line renderer for Claude Code.
 *
 * Claude Code pipes session JSON to the status line command on stdin; this
 * module turns that JSON into one ANSI-colored line. Everything that touches
 * the outside world (clock, home dir, git, transcript totals, terminal width)
 * is passed in through `env`, so tests never depend on the machine.
 *
 * Field reference: https://code.claude.com/docs/en/statusline
 */

import { execFileSync } from "node:child_process";
import { homedir } from "node:os";

/** Toggleable segments, in display order. */
export const ITEMS = ["directory", "branch", "tokens", "timer", "cost", "burn", "context", "limits", "model"];
export const THEMES = ["default", "mono"];

export const DEFAULTS = Object.freeze({
	...Object.fromEntries(ITEMS.map((i) => [i, true])),
	separator: true,
	theme: "default",
});

/** When the line is wider than the terminal, segments are dropped in this order. */
export const DROP_ORDER = ["burn", "timer", "directory", "branch", "tokens", "model", "context", "cost", "limits"];

/** SGR codes per role. Bold + normal-intensity colors read well on light and dark themes. */
const COLORS = {
	dir: "1;36",
	branch: "1;35",
	input: "1;34",
	output: "1;32",
	time: "1;33",
	cost: "1;32",
	good: "1;32",
	warn: "1;33",
	bad: "1;31",
	strong: "1",
};

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const num = (v) => (isNum(v) ? v : 0);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** 950 → "950", 12400 → "12.4k", 200000 → "200k", 1048576 → "1M". */
export function human(n) {
	n = num(n);
	const fmt = (v, suffix) => {
		const s = v.toFixed(1);
		return (s.endsWith(".0") ? s.slice(0, -2) : s) + suffix;
	};
	if (n >= 999_950) return fmt(n / 1e6, "M");
	if (n >= 1000) return fmt(n / 1e3, "k");
	return String(Math.round(n));
}

/** Seconds → "m:ss" or "h:mm:ss". */
export function duration(seconds) {
	const s = Math.max(0, Math.floor(num(seconds)));
	const h = Math.floor(s / 3600);
	const m = Math.floor((s % 3600) / 60);
	const ss = String(s % 60).padStart(2, "0");
	return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** A reset timestamp (epoch s, epoch ms, or ISO string) as epoch ms; NaN if unusable. */
export function resetTime(value) {
	let t = typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) : NaN;
	if (!Number.isFinite(t) || t <= 0) return NaN;
	return t < 1e12 ? t * 1000 : t;
}

/**
 * Time until a reset, as "35m", "2h09m" or "3d11h". Claude Code sends epoch
 * seconds; epoch ms and ISO strings are accepted too. "" when unknown or past.
 */
export function resetIn(value, now = Date.now()) {
	const t = resetTime(value);
	if (Number.isNaN(t)) return "";
	const s = Math.floor((t - now) / 1000);
	if (s <= 0) return "";
	const d = Math.floor(s / 86400);
	const h = Math.floor((s % 86400) / 3600);
	const m = Math.floor((s % 3600) / 60);
	if (d > 0) return `${d}d${h}h`;
	return h > 0 ? `${h}h${String(m).padStart(2, "0")}m` : `${m}m`;
}

/** Terminal columns a string occupies: ANSI stripped, ⚡ is double-width. */
export function visibleWidth(text) {
	let w = 0;
	for (const ch of text.replace(/\x1b\[[0-9;]*m/g, "")) w += ch === "⚡" ? 2 : 1;
	return w;
}

/** Current branch (or short SHA when detached); "" outside a repo. */
export function gitBranch(dir) {
	if (!dir) return "";
	const git = (args) =>
		execFileSync("git", ["-C", dir, ...args], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
			timeout: 500,
		}).trim();
	try {
		return git(["symbolic-ref", "--short", "-q", "HEAD"]);
	} catch {
		try {
			return git(["rev-parse", "--short", "HEAD"]);
		} catch {
			return "";
		}
	}
}

/**
 * Render one status line.
 * @param {object} input  session JSON from Claude Code
 * @param {object} config segment toggles + theme (see DEFAULTS)
 * @param {{now?: number, home?: string, getBranch?: (dir: string) => string,
 *          totals?: {input: number, output: number} | null, columns?: number}} env
 *   totals: cumulative session tokens from the transcript (null = unknown)
 *   columns: terminal width; segments are dropped (DROP_ORDER) to fit
 */
export function render(input, config = DEFAULTS, env = {}) {
	input = input && typeof input === "object" ? input : {};
	const cfg = { ...DEFAULTS, ...config };
	const now = env.now ?? Date.now();
	const home = env.home ?? homedir();
	const getBranch = env.getBranch ?? gitBranch;
	const totals = env.totals ?? null;
	const mono = cfg.theme === "mono";

	const paint = (role, text) => (mono || !role || !COLORS[role] ? text : `\x1b[${COLORS[role]}m${text}\x1b[0m`);
	const segs = []; // { group, item, text }
	const add = (group, item, text) => cfg[item] && text && segs.push({ group, item, text });
	const cw = input.context_window ?? {};
	const cost = input.cost ?? {};

	// Location: directory + git branch
	const dir = input.workspace?.current_dir ?? input.cwd ?? "";
	if (dir) {
		const short = home && (dir === home || dir.startsWith(home + "/")) ? "~" + dir.slice(home.length) : dir;
		add("loc", "directory", paint("dir", short));
		if (cfg.branch) {
			const branch = getBranch(dir);
			if (branch) add("loc", "branch", paint("branch", `(${branch})`));
		}
	}

	// Session tokens (from the transcript): ↑ new input incl. cache writes, ↓ output
	const fmtTok = (v) => (totals ? human(v) : "—");
	add("tok", "tokens", `${paint("input", "↑" + fmtTok(totals?.input))} ${paint("output", "↓" + fmtTok(totals?.output))}`);

	// Time spent waiting on the API. (No tok/s: the status line only gets total
	// API time, which includes prompt processing, latency and retries, so any
	// tokens-per-second figure derived from it would be misleading.)
	add("time", "timer", `api ${paint("time", duration(num(cost.total_api_duration_ms) / 1000))}`);

	// Cost + projected burn per hour of wall-clock session time
	const usd = num(cost.total_cost_usd);
	const wallMs = num(cost.total_duration_ms);
	add("money", "cost", paint("cost", `$${usd.toFixed(2)}`));
	if (usd > 0 && wallMs >= 60_000) add("money", "burn", `~$${(usd / (wallMs / 3_600_000)).toFixed(2)}/h`);

	// Context: Claude Code's used_percentage (relative to the auto-compact
	// window on current versions, so 100% ≈ compaction), plus tokens in context.
	let pct = isNum(cw.used_percentage) ? cw.used_percentage : null;
	if (pct === null && num(cw.context_window_size) > 0 && isNum(cw.total_input_tokens)) {
		pct = (cw.total_input_tokens * 100) / cw.context_window_size;
	}
	if (pct !== null) {
		pct = clamp(pct, 0, 100);
		let cells = "";
		for (let i = 0; i < 10; i++) cells += pct > i * 10 ? "▄" : "▁";
		const inCtx = num(cw.total_input_tokens) > 0 ? ` · ${human(cw.total_input_tokens)}` : "";
		add("ctx", "context", paint(pct > 90 ? "bad" : pct > 70 ? "warn" : null, `${cells} ${Math.round(pct)}%${inCtx}`));
	}

	// Plan usage left (claude.ai subscriptions) and spend limit (gateways / API orgs)
	const leftRole = (left) => (left < 10 ? "bad" : left < 30 ? "warn" : "good");
	const limits = [];
	// Claude Code drops a window once its resets_at passes and only re-adds it
	// after the next response, so while the user is on a plan (the other window
	// is present) a missing window means it just reset: 100% left. With no plan
	// windows at all (API key, spend-limit only, session start) nothing is shown.
	const windows = [["five_hour", "5h"], ["seven_day", "7d"]];
	const onPlan = windows.some(([key]) => isNum(input.rate_limits?.[key]?.used_percentage));
	for (const [key, label] of onPlan ? windows : []) {
		const lim = input.rate_limits?.[key];
		const known = isNum(lim?.used_percentage);
		const expired = known && resetTime(lim.resets_at) <= now; // stale window: it has reset
		const used = known && !expired ? lim.used_percentage : 0;
		const left = Math.round(clamp(100 - used, 0, 100));
		const reset = known && !expired ? resetIn(lim.resets_at, now) : "";
		limits.push(`${label} ${paint(leftRole(left), `${left}% left`)}${reset ? ` ↻${reset}` : ""}`);
	}
	const spend = input.rate_limits?.spend_limit;
	if (isNum(spend?.used_percentage)) {
		const expired = resetTime(spend.resets_at) <= now;
		const left = expired ? 100 : Math.round(clamp(100 - spend.used_percentage, 0, 100));
		const usdPart =
			!expired && isNum(spend.used_usd) && isNum(spend.limit_usd) ? ` ($${Math.round(spend.used_usd)}/$${Math.round(spend.limit_usd)})` : "";
		const reset = expired ? "" : resetIn(spend.resets_at, now);
		limits.push(`spend ${paint(leftRole(left), `${left}% left`)}${usdPart}${reset ? ` ↻${reset}` : ""}`);
	}
	if (limits.length) add("lim", "limits", limits.join("  "));

	add("model", "model", paint("strong", input.model?.display_name ?? input.model?.id ?? "?"));

	const sep = cfg.separator ? " │ " : "   ";
	const assemble = (list) => {
		const groups = [];
		for (const s of list) {
			const last = groups[groups.length - 1];
			if (last && last.group === s.group) last.parts.push(s.text);
			else groups.push({ group: s.group, parts: [s.text] });
		}
		return groups.map((g) => g.parts.join(" ")).join(sep);
	};

	let line = assemble(segs);
	const budget = isNum(env.columns) && env.columns > 0 ? env.columns - 2 : Infinity;
	for (const item of DROP_ORDER) {
		if (visibleWidth(line) <= budget) break;
		const kept = segs.filter((s) => s.item !== item);
		if (kept.length === segs.length) continue;
		segs.length = 0;
		segs.push(...kept);
		line = assemble(segs);
	}
	return line;
}
