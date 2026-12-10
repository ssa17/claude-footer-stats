import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, symlinkSync, lstatSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../bin/cli.mjs", import.meta.url));
let dir;

// Every test gets its own hermetic Claude config dir: never touch the real ~/.claude.
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "cfs-test-"));
});

const run = (args, input) =>
	spawnSync(process.execPath, [CLI, ...args], {
		input,
		encoding: "utf8",
		env: { ...process.env, CLAUDE_CONFIG_DIR: dir, CLAUDE_FOOTER_STATS_DEBUG: "" },
	});
const settings = () => JSON.parse(readFileSync(join(dir, "settings.json"), "utf8"));
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");

test("render reads stdin and prints one line", () => {
	const r = run(["render"], JSON.stringify({ model: { display_name: "Sonnet 5.5" }, cost: { total_cost_usd: 1.5 } }));
	assert.equal(r.status, 0);
	assert.equal(r.stdout.split("\n").filter(Boolean).length, 1);
	assert.ok(strip(r.stdout).includes("$1.50"));
	assert.ok(strip(r.stdout).includes("Sonnet 5.5"));
});

test("render with no command when stdin is piped", () => {
	const r = run([], "{}");
	assert.equal(r.status, 0);
	assert.ok(strip(r.stdout).includes("↑— ↓—"), "no transcript means unknown, not zero");
});

test("render reads session totals from the transcript", () => {
	const tx = join(dir, "s.jsonl");
	const line = JSON.stringify({ type: "assistant", message: { id: "m1", usage: { input_tokens: 1200, output_tokens: 3400 } } }) + "\n";
	writeFileSync(tx, line + line);
	const r = run(["render"], JSON.stringify({ transcript_path: tx, cost: { total_api_duration_ms: 34_000 } }));
	assert.ok(strip(r.stdout).includes("↑1.2k ↓3.4k"), r.stdout);
	assert.ok(strip(r.stdout).includes("api 0:34"));
});

test("render respects COLUMNS", () => {
	const input = JSON.stringify({ workspace: { current_dir: "/tmp/somewhere/deep" }, cost: { total_cost_usd: 1, total_duration_ms: 600_000 }, model: { display_name: "Opus" } });
	const wide = spawnSync(process.execPath, [CLI, "render"], { input, encoding: "utf8", env: { ...process.env, CLAUDE_CONFIG_DIR: dir, COLUMNS: "300" } });
	const narrow = spawnSync(process.execPath, [CLI, "render"], { input, encoding: "utf8", env: { ...process.env, CLAUDE_CONFIG_DIR: dir, COLUMNS: "40" } });
	assert.ok(strip(wide.stdout).includes("/h"));
	assert.ok(!strip(narrow.stdout).includes("/h"));
});

test("malformed JSON degrades to one plain line, exit 0", () => {
	const r = run(["render"], "{nope");
	assert.equal(r.status, 0);
	assert.match(r.stdout, /^claude-footer-stats: .+\n$/);
});

test("install writes statusLine and keeps other settings", () => {
	writeFileSync(join(dir, "settings.json"), JSON.stringify({ theme: "auto", model: "sonnet" }));
	const r = run(["install"]);
	assert.equal(r.status, 0, r.stderr);
	const s = settings();
	assert.equal(s.theme, "auto");
	assert.equal(s.model, "sonnet");
	assert.equal(s.statusLine.type, "command");
	assert.match(s.statusLine.command, /^node ".*cli\.mjs" render$/, "node from PATH, not a versioned execPath");
	assert.ok(existsSync(join(dir, "settings.json.claude-footer-stats.bak")), "backup made");
});

test("installed command actually renders", () => {
	run(["install"]);
	const r = spawnSync("sh", ["-c", settings().statusLine.command], { input: '{"model":{"display_name":"Opus"}}', encoding: "utf8" });
	assert.equal(r.status, 0, r.stderr);
	assert.ok(strip(r.stdout).includes("↑— ↓—") && strip(r.stdout).includes("Opus"), r.stdout);
});

test("install refuses to replace someone else's status line without --force", () => {
	writeFileSync(join(dir, "settings.json"), JSON.stringify({ statusLine: { type: "command", command: "~/.claude/statusline.sh" } }));
	const r = run(["install"]);
	assert.equal(r.status, 1);
	assert.match(r.stderr, /--force/);
	assert.equal(settings().statusLine.command, "~/.claude/statusline.sh");

	assert.equal(run(["install", "--force"]).status, 0);
	assert.match(settings().statusLine.command, /cli\.mjs/);
	const bak = JSON.parse(readFileSync(join(dir, "settings.json.claude-footer-stats.bak"), "utf8"));
	assert.equal(bak.statusLine.command, "~/.claude/statusline.sh", "original kept in backup");
});

test("install is idempotent", () => {
	assert.equal(run(["install"]).status, 0);
	const r = run(["install"]);
	assert.equal(r.status, 0);
	assert.match(r.stdout, /updated/);
});

test("install refuses to touch an unparseable settings.json", () => {
	writeFileSync(join(dir, "settings.json"), "{ broken");
	const r = run(["install"]);
	assert.notEqual(r.status, 0);
	assert.equal(readFileSync(join(dir, "settings.json"), "utf8"), "{ broken");
});

test("install refuses a settings.json that isn't an object", () => {
	writeFileSync(join(dir, "settings.json"), "null");
	const r = run(["install"]);
	assert.equal(r.status, 1);
	assert.match(r.stderr, /not a JSON object/);
	assert.ok(!r.stderr.includes("    at "), "clean message, no stack trace");
});

test("install keeps a symlinked settings.json a symlink", () => {
	const real = join(dir, "dotfiles", "settings.json");
	mkdirSync(join(dir, "dotfiles"));
	writeFileSync(real, JSON.stringify({ theme: "dark" }));
	symlinkSync(real, join(dir, "settings.json"));
	assert.equal(run(["install"]).status, 0);
	assert.ok(lstatSync(join(dir, "settings.json")).isSymbolicLink(), "link preserved");
	const s = JSON.parse(readFileSync(real, "utf8"));
	assert.equal(s.theme, "dark");
	assert.ok(s.statusLine, "real file updated");
});

test("uninstall removes only our status line", () => {
	run(["install"]);
	assert.equal(run(["uninstall"]).status, 0);
	assert.equal(settings().statusLine, undefined);

	writeFileSync(join(dir, "settings.json"), JSON.stringify({ statusLine: { type: "command", command: "other.sh" } }));
	assert.equal(run(["uninstall"]).status, 1);
	assert.equal(settings().statusLine.command, "other.sh");
});

test("hide / show / theme / reset persist to footer-stats.json", () => {
	assert.equal(run(["hide", "cost"]).status, 0);
	assert.equal(run(["theme", "mono"]).status, 0);
	const prefs = JSON.parse(readFileSync(join(dir, "footer-stats.json"), "utf8"));
	assert.equal(prefs.cost, false);
	assert.equal(prefs.theme, "mono");

	const r = run(["render"], JSON.stringify({ cost: { total_cost_usd: 3 } }));
	assert.ok(!r.stdout.includes("$3.00"), "hidden segment gone");
	assert.ok(!r.stdout.includes("\x1b["), "mono theme applied");

	run(["show", "cost"]);
	run(["reset"]);
	const reset = JSON.parse(readFileSync(join(dir, "footer-stats.json"), "utf8"));
	assert.equal(reset.cost, true);
	assert.equal(reset.theme, "default");
});

test("bad item / theme / command exit non-zero with a hint", () => {
	assert.match(run(["hide", "nope"]).stderr, /Items:/);
	assert.match(run(["theme", "neon"]).stderr, /Themes:/);
	assert.equal(run(["frobnicate"]).status, 1);
});

test("malformed prefs fall back to defaults", () => {
	writeFileSync(join(dir, "footer-stats.json"), JSON.stringify({ cost: "no", theme: "neon", bogus: 1 }));
	const r = run(["status"]);
	assert.match(r.stdout, /\[x\] cost/);
	assert.match(r.stdout, /theme: default/);
});

test("debug mode failing to write never breaks the status line", () => {
	const r = spawnSync(process.execPath, [CLI, "render"], {
		input: '{"model":{"id":"x"}}',
		encoding: "utf8",
		env: { ...process.env, CLAUDE_CONFIG_DIR: join(dir, "does", "not", "exist"), CLAUDE_FOOTER_STATS_DEBUG: "1" },
	});
	assert.equal(r.status, 0);
	assert.ok(r.stdout.includes("x"), r.stdout);
	assert.ok(!r.stdout.startsWith("claude-footer-stats:"));
});

test("debug mode saves the raw input", () => {
	spawnSync(process.execPath, [CLI, "render"], {
		input: '{"model":{"id":"x"}}',
		env: { ...process.env, CLAUDE_CONFIG_DIR: dir, CLAUDE_FOOTER_STATS_DEBUG: "1" },
	});
	assert.equal(readFileSync(join(dir, "footer-stats-last.json"), "utf8"), '{"model":{"id":"x"}}');
});

test("--version matches package.json", () => {
	const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
	assert.equal(run(["--version"]).stdout.trim(), pkg.version);
});
