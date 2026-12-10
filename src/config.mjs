/**
 * Preferences and Claude Code settings I/O.
 *
 * Files (all inside the Claude config dir, `$CLAUDE_CONFIG_DIR` or ~/.claude):
 *   footer-stats.json   this tool's own preferences
 *   settings.json       Claude Code settings; only the `statusLine` key is touched
 *   footer-stats-cache.json  transcript read offsets + running token totals
 */

import { readFileSync, writeFileSync, renameSync, existsSync, copyFileSync, mkdirSync, realpathSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { DEFAULTS, ITEMS, THEMES } from "./render.mjs";

export const MARKER = "claude-footer-stats";

export const configDir = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
export const prefsPath = () => join(configDir(), "footer-stats.json");
export const settingsPath = () => join(configDir(), "settings.json");
export const cachePath = () => join(configDir(), "footer-stats-cache.json");

/** Write via temp file + rename so a crash never leaves a half-written file. */
function writeJsonAtomic(path, data) {
	// Follow symlinks (dotfiles setups) so we update the real file instead of
	// replacing the link with a plain copy.
	try {
		path = realpathSync(path);
	} catch {}
	mkdirSync(dirname(path), { recursive: true });
	const tmp = `${path}.${process.pid}.tmp`;
	writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
	renameSync(tmp, path);
}

/** Keep only known keys with valid values; anything else falls back to defaults. */
export function sanitize(raw) {
	const out = { ...DEFAULTS };
	if (!raw || typeof raw !== "object") return out;
	for (const key of [...ITEMS, "separator"]) if (typeof raw[key] === "boolean") out[key] = raw[key];
	if (THEMES.includes(raw.theme)) out.theme = raw.theme;
	return out;
}

/** Missing, unreadable, or malformed prefs mean "show everything". */
export function loadPrefs() {
	try {
		return sanitize(JSON.parse(readFileSync(prefsPath(), "utf8")));
	} catch {
		return { ...DEFAULTS };
	}
}

export function savePrefs(prefs) {
	const clean = sanitize(prefs);
	writeJsonAtomic(prefsPath(), clean);
	return clean;
}

function readSettings() {
	const path = settingsPath();
	if (!existsSync(path)) return {};
	let data;
	try {
		data = JSON.parse(readFileSync(path, "utf8"));
	} catch (e) {
		throw new Error(`cannot parse ${path}: ${e.message}. Fix it by hand; nothing was changed.`);
	}
	if (!data || typeof data !== "object" || Array.isArray(data)) {
		throw new Error(`${path} is not a JSON object. Fix it by hand; nothing was changed.`);
	}
	return data;
}

/** One-time backup before the first edit, so the user's original is never lost. */
function backupSettings() {
	const path = settingsPath();
	const bak = `${path}.${MARKER}.bak`;
	if (existsSync(path) && !existsSync(bak)) copyFileSync(path, bak);
	return bak;
}

export const isOurs = (command, cliPath) =>
	typeof command === "string" && (command.includes(MARKER) || (cliPath && command.includes(cliPath)));

/**
 * Point Claude Code's statusLine at this tool.
 * Refuses to replace someone else's status line unless `force` is set.
 */
export function install({ command, cliPath, force = false }) {
	const settings = readSettings();
	const current = settings.statusLine;
	if (current && !isOurs(current.command, cliPath) && !force) {
		return { status: "foreign", existing: current.command ?? JSON.stringify(current) };
	}
	const backup = backupSettings();
	settings.statusLine = { type: "command", command };
	writeJsonAtomic(settingsPath(), settings);
	return { status: current ? "updated" : "installed", path: settingsPath(), backup };
}

/** Remove our statusLine entry; leaves anyone else's alone. */
export function uninstall({ cliPath } = {}) {
	const settings = readSettings();
	const current = settings.statusLine;
	if (!current) return { status: "absent" };
	if (!isOurs(current.command, cliPath)) return { status: "foreign", existing: current.command };
	backupSettings();
	delete settings.statusLine;
	writeJsonAtomic(settingsPath(), settings);
	return { status: "removed", path: settingsPath() };
}
