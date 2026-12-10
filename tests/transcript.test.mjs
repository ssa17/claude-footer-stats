import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { sessionTotals, accumulate } from "../src/transcript.mjs";

// Mirrors the real format: one line per content block, same message.id and usage.
const assistant = (id, usage) =>
	JSON.stringify({ type: "assistant", requestId: `req_${id}`, isSidechain: false, message: { id, role: "assistant", usage } }) + "\n";
const user = () => JSON.stringify({ type: "user", message: { role: "user", content: "hi" } }) + "\n";
const U = (input, output, cacheWrite = 0, cacheRead = 0) => ({
	input_tokens: input,
	output_tokens: output,
	cache_creation_input_tokens: cacheWrite,
	cache_read_input_tokens: cacheRead,
});

const setup = () => {
	const dir = mkdtempSync(join(tmpdir(), "cfs-tx-"));
	return { dir, path: join(dir, "session.jsonl"), cache: join(dir, "cache.json") };
};

test("sums each response once, counting cache writes but not cache reads as input", () => {
	const { path, cache } = setup();
	writeFileSync(
		path,
		user() +
			assistant("msg_1", U(10, 200, 5000, 0)) +
			assistant("msg_1", U(10, 200, 5000, 0)) + // same response, second content block
			assistant("msg_1", U(10, 200, 5000, 0)) +
			user() +
			assistant("msg_2", U(3, 50, 100, 90_000)),
	);
	assert.deepEqual(sessionTotals(path, cache), { input: 10 + 5000 + 3 + 100, output: 250 });
});

test("incremental reads give the same totals as a full read", () => {
	const { path, cache } = setup();
	writeFileSync(path, assistant("msg_1", U(1, 10)));
	assert.deepEqual(sessionTotals(path, cache), { input: 1, output: 10 });
	appendFileSync(path, assistant("msg_1", U(1, 10)) + assistant("msg_2", U(2, 20)));
	assert.deepEqual(sessionTotals(path, cache), { input: 3, output: 30 }, "dedupe survives the read boundary");
	assert.deepEqual(sessionTotals(path, null), { input: 3, output: 30 }, "matches a cacheless full read");
	const c = JSON.parse(readFileSync(cache, "utf8"))[path];
	assert.equal(c.offset, readFileSync(path).length);
});

test("a partially written last line is picked up on the next read", () => {
	const { path, cache } = setup();
	const line = assistant("msg_1", U(1, 10));
	writeFileSync(path, line.slice(0, 20));
	assert.deepEqual(sessionTotals(path, cache), { input: 0, output: 0 });
	appendFileSync(path, line.slice(20));
	assert.deepEqual(sessionTotals(path, cache), { input: 1, output: 10 });
});

test("a rewritten (shorter) transcript is re-read from the start", () => {
	const { path, cache } = setup();
	writeFileSync(path, assistant("msg_1", U(100, 1000)) + assistant("msg_2", U(100, 1000)));
	sessionTotals(path, cache);
	writeFileSync(path, assistant("msg_9", U(1, 1)));
	assert.deepEqual(sessionTotals(path, cache), { input: 1, output: 1 });
});

test("subagent transcripts are included", () => {
	const { dir, path, cache } = setup();
	writeFileSync(path, assistant("msg_1", U(1, 10)));
	mkdirSync(join(dir, "session", "subagents"), { recursive: true });
	writeFileSync(join(dir, "session", "subagents", "agent-a.jsonl"), assistant("msg_a", U(2, 20)));
	writeFileSync(join(dir, "session", "subagents", "agent-a.meta.json"), "{}");
	assert.deepEqual(sessionTotals(path, cache), { input: 3, output: 30 });
});

test("multibyte text keeps byte offsets correct", () => {
	const { path, cache } = setup();
	const withEmoji = JSON.stringify({ type: "assistant", message: { id: "m1", content: "héllo ⚡ 日本", usage: U(1, 1) } }) + "\n";
	writeFileSync(path, withEmoji);
	sessionTotals(path, cache);
	appendFileSync(path, assistant("m2", U(1, 1)));
	assert.deepEqual(sessionTotals(path, cache), { input: 2, output: 2 });
});

test("junk lines, non-assistant usage and missing files are tolerated", () => {
	const { dir, path, cache } = setup();
	writeFileSync(path, '{"usage": broken\n' + JSON.stringify({ type: "user", message: { usage: U(9, 9) } }) + "\n" + assistant("m", U(1, 1)));
	assert.deepEqual(sessionTotals(path, cache), { input: 1, output: 1 });
	assert.equal(sessionTotals(join(dir, "missing.jsonl"), cache), null);
	assert.equal(sessionTotals(undefined, cache), null);
	assert.equal(sessionTotals("/etc/passwd", cache), null, "only .jsonl transcripts are read");
});

test("an unwritable cache never breaks totals", () => {
	const { path } = setup();
	writeFileSync(path, assistant("m", U(1, 1)));
	assert.deepEqual(sessionTotals(path, "/nonexistent-dir/cache.json"), { input: 1, output: 1 });
});

test("accumulate consumes only complete lines", () => {
	const e = { lastId: null, input: 0, output: 0 };
	assert.equal(accumulate(e, "no newline"), 0);
	const line = assistant("m", U(1, 2));
	assert.equal(accumulate(e, line + "partial"), Buffer.byteLength(line));
	assert.equal(e.output, 2);
});
