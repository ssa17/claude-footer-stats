#!/usr/bin/env node
/**
 * claude-footer-stats CLI.
 *
 *   claude-footer-stats render       read session JSON on stdin, print the line
 *                                    (what Claude Code runs; also the default
 *                                    when stdin is piped and no command given)
 *   claude-footer-stats install      point Claude Code's statusLine here
 *   claude-footer-stats uninstall    remove it again
 *   claude-footer-stats status       show which segments are on
 *   claude-footer-stats hide <item>  / show <item> / theme <name> / reset
 */

import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { render, ITEMS, THEMES, DEFAULTS } from "../src/render.mjs";
import { loadPrefs, savePrefs, install, uninstall, prefsPath, configDir, cachePath } from "../src/config.mjs";
import { sessionTotals } from "../src/transcript.mjs";

const CLI_PATH = realpathSync(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const [cmd, ...args] = process.argv.slice(2);

const quote = (s) => `"${s.replace(/(["\\$`])/g, "\\$1")}"`;
const die = (msg) => {
	console.error(`claude-footer-stats: ${msg}`);
	process.exit(1);
};

function doRender() {
	let raw = "";
	try {
		raw = readFileSync(0, "utf8");
	} catch {}
	if (process.env.CLAUDE_FOOTER_STATS_DEBUG) {
		try {
			writeFileSync(join(configDir(), "footer-stats-last.json"), raw);
		} catch {} // debugging must never cost the user their status line
	}
	try {
		const input = raw.trim() ? JSON.parse(raw) : {};
		const prefs = loadPrefs();
		const needTotals = prefs.tokens;
		const env = {
			totals: needTotals ? sessionTotals(input.transcript_path, cachePath()) : null,
			columns: Number(process.env.COLUMNS) || undefined,
		};
		process.stdout.write(render(input, prefs, env) + "\n");
	} catch (e) {
		// Never break Claude Code's UI: collapse to one plain line, exit 0.
		process.stdout.write(`claude-footer-stats: ${String(e?.message ?? e).split("\n")[0]}\n`);
	}
}

function printStatus(prefs) {
	console.log(`prefs: ${prefsPath()}`);
	for (const item of [...ITEMS, "separator"]) console.log(`  [${prefs[item] ? "x" : " "}] ${item}`);
	console.log(`  theme: ${prefs.theme}`);
}

const HELP = `claude-footer-stats ${pkg.version}
Colored session stats for the Claude Code status line.

Usage:
  claude-footer-stats install [--force]   set it as your Claude Code status line
  claude-footer-stats uninstall           remove it from your settings
  claude-footer-stats status              list segments and theme
  claude-footer-stats hide <item>         hide a segment
  claude-footer-stats show <item>         show a segment
  claude-footer-stats theme <name>        ${THEMES.join(" | ")}
  claude-footer-stats reset               back to defaults
  claude-footer-stats render              render from session JSON on stdin

Items: ${[...ITEMS, "separator"].join(", ")}`;

switch (cmd) {
	case undefined:
		if (process.stdin.isTTY) console.log(HELP);
		else doRender();
		break;
	case "render":
		doRender();
		break;
	case "install": {
		// `node` from PATH, not process.execPath: Homebrew/nvm execPaths contain the
		// node version and would break on the next node upgrade.
		const command = `node ${quote(CLI_PATH)} render`;
		let r;
		try {
			r = install({ command, cliPath: CLI_PATH, force: args.includes("--force") });
		} catch (e) {
			die(e.message);
		}
		if (r.status === "foreign") {
			die(`you already have a status line:\n  ${r.existing}\nRe-run with --force to replace it (a backup is kept).`);
		}
		console.log(`✔ status line ${r.status} in ${r.path}`);
		console.log(`  backup: ${r.backup}`);
		console.log("  It appears on your next message in Claude Code.");
		break;
	}
	case "uninstall": {
		let r;
		try {
			r = uninstall({ cliPath: CLI_PATH });
		} catch (e) {
			die(e.message);
		}
		if (r.status === "absent") console.log("no status line configured, nothing to do");
		else if (r.status === "foreign") die(`the configured status line isn't ours, left it alone:\n  ${r.existing}`);
		else console.log(`✔ status line removed from ${r.path}`);
		break;
	}
	case "status":
		printStatus(loadPrefs());
		break;
	case "hide":
	case "show": {
		const item = args[0];
		if (![...ITEMS, "separator"].includes(item)) die(`unknown item "${item ?? ""}". Items: ${[...ITEMS, "separator"].join(", ")}`);
		printStatus(savePrefs({ ...loadPrefs(), [item]: cmd === "show" }));
		break;
	}
	case "theme": {
		if (!THEMES.includes(args[0])) die(`unknown theme "${args[0] ?? ""}". Themes: ${THEMES.join(", ")}`);
		printStatus(savePrefs({ ...loadPrefs(), theme: args[0] }));
		break;
	}
	case "reset":
		printStatus(savePrefs({ ...DEFAULTS }));
		break;
	case "-v":
	case "--version":
		console.log(pkg.version);
		break;
	case "-h":
	case "--help":
	case "help":
		console.log(HELP);
		break;
	default:
		die(`unknown command "${cmd}". Run with --help.`);
}
