/**
 * Cumulative session token totals from Claude Code transcripts.
 *
 * Claude Code's status line JSON only reports the tokens in the CURRENT
 * context (from the most recent response), not session totals. The totals
 * live in the transcript JSONL (`transcript_path`), plus one JSONL per
 * subagent in `<transcript without .jsonl>/subagents/`.
 *
 * Each API response is written as several consecutive lines (one per content
 * block) sharing `message.id` with identical `usage`, so each id is counted
 * once. Files are read incrementally: a small cache remembers the byte offset
 * and running totals per file, so a long session costs only its new lines.
 */

import { openSync, readSync, closeSync, fstatSync, readdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";

const MAX_CACHE_ENTRIES = 200;

const toNum = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/**
 * Add the usage of every complete line in `text` to `entry`. Returns the
 * number of bytes consumed (up to and including the last newline) so a
 * partially written trailing line is re-read next time.
 */
export function accumulate(entry, text) {
	const end = text.lastIndexOf("\n");
	if (end === -1) return 0;
	for (const line of text.slice(0, end).split("\n")) {
		if (!line.includes('"usage"')) continue;
		let rec;
		try {
			rec = JSON.parse(line);
		} catch {
			continue;
		}
		const msg = rec?.message;
		const usage = msg?.usage;
		if (rec?.type !== "assistant" || !usage) continue;
		const id = msg.id ?? rec.requestId ?? null;
		if (id && id === entry.lastId) continue; // repeated content block of the same response
		entry.lastId = id;
		entry.input += toNum(usage.input_tokens) + toNum(usage.cache_creation_input_tokens);
		entry.output += toNum(usage.output_tokens);
	}
	return Buffer.byteLength(text.slice(0, end + 1), "utf8");
}

function readFrom(path, entry) {
	let fd;
	try {
		fd = openSync(path, "r");
		const size = fstatSync(fd).size;
		if (size < entry.offset) Object.assign(entry, { offset: 0, lastId: null, input: 0, output: 0 }); // rewritten
		if (size === entry.offset) return;
		const buf = Buffer.alloc(size - entry.offset);
		readSync(fd, buf, 0, buf.length, entry.offset);
		entry.offset += accumulate(entry, buf.toString("utf8"));
	} finally {
		if (fd !== undefined) closeSync(fd);
	}
}

/**
 * @returns {{input: number, output: number} | null} null when the transcript
 *   can't be read (unknown path, permissions), so callers can show "—".
 */
export function sessionTotals(transcriptPath, cachePath) {
	if (typeof transcriptPath !== "string" || !transcriptPath.endsWith(".jsonl")) return null;

	let cache = {};
	if (cachePath) {
		try {
			cache = JSON.parse(readFileSync(cachePath, "utf8")) ?? {};
		} catch {}
	}

	const files = [transcriptPath];
	try {
		const sub = join(transcriptPath.slice(0, -".jsonl".length), "subagents");
		for (const f of readdirSync(sub)) if (f.endsWith(".jsonl")) files.push(join(sub, f));
	} catch {}

	const totals = { input: 0, output: 0 };
	const now = Date.now();
	for (const file of files) {
		const entry = { offset: 0, lastId: null, input: 0, output: 0, ...cache[file] };
		try {
			readFrom(file, entry);
		} catch {
			if (file === transcriptPath) return null;
			continue;
		}
		entry.seen = now;
		cache[file] = entry;
		totals.input += entry.input;
		totals.output += entry.output;
	}

	if (cachePath) {
		const keys = Object.keys(cache).sort((a, b) => toNum(cache[b].seen) - toNum(cache[a].seen));
		for (const k of keys.slice(MAX_CACHE_ENTRIES)) delete cache[k];
		try {
			const tmp = `${cachePath}.${process.pid}.tmp`;
			writeFileSync(tmp, JSON.stringify(cache));
			renameSync(tmp, cachePath);
		} catch {} // a cache we can't write just means a full read next time
	}
	return totals;
}
