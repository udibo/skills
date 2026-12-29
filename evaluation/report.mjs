// Combine the changed-build qualification with the original controls and one holdout.
// Read-only. Never print prompts, generated code, logs or provider data.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const run = resolve(process.argv[2]);
const qualification = join(run, "qualification");
const read = (base, ...parts) => JSON.parse(readFileSync(join(base, ...parts), "utf8"));
const digest = obj => createHash("sha256").update(JSON.stringify(obj)).digest("hex");
const protocol = read(run, "protocol.json");
const release = read(run, "final.json").candidate;
const next = read(qualification, "protocol.json");
assert.notEqual(release, protocol.candidate);
assert.equal(next.candidate, release);
assert.equal(next.revision, protocol.revision);
assert.equal(next.sourceDevelopment, protocol.development);
assert.equal(next.holdout, protocol.holdout);

const attempts = new Set();
const agents = new Set();
const pairs = new Map();
const evidence = [];

function collect(base, name, size, hash, build, phase) {
  const queue = read(base, name);
  assert.equal(queue.length, size);
  assert.equal(digest(queue), hash);
  for (const task of queue) {
    assert.match(task.id, /^[\da-f-]{36}$/);
    assert(!attempts.has(task.id));
    attempts.add(task.id);
    const lease = read(base, task.id, "lease.json");
    const result = read(base, task.id, "result.json");
    for (const key of Object.keys(task)) assert.equal(lease[key], task[key]);
    for (const key of Object.keys(lease)) assert.equal(result[key], lease[key]);
    assert.equal(typeof result.pass, "boolean");
    assert.deepEqual(result.agent, read(base, task.id, "started.json").agent);
    assert(result.agent.description && !agents.has(result.agent.description), "Use unique agent IDs");
    agents.add(result.agent.description);
    assert(["plugin", "baseline"].includes(task.arm));
    assert.equal(result.pluginHash, task.arm === "plugin" ? build : null);
    const row = pairs.get(task.pair) ?? {};
    const key = task.arm === "baseline" ? "control" : phase;
    assert(!row[key]);
    for (const previous of Object.values(row)) {
      for (const field of ["stack", "job", "variant", "taskHash", "appHash"]) {
        assert.equal(result[field], previous[field]);
      }
    }
    row[key] = result;
    pairs.set(task.pair, row);
    evidence.push(result);
  }
}

collect(run, "development.json", 48, protocol.development, protocol.candidate, "early");
collect(qualification, "development.json", 24, next.development, release, "release");
assert.equal(pairs.size, 24);
for (const row of pairs.values()) assert(row.early && row.control && row.release);
// Do not read the holdout schedule until the original run has 72 result files.
const folders = readdirSync(run, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && /^[\da-f-]{36}$/.test(entry.name));
assert.equal(folders.filter(entry => readdirSync(join(run, entry.name)).includes("result.json")).length, 72);
collect(run, "holdout.json", 24, protocol.holdout, release, "release");
const rows = [...pairs.values()].sort((a, b) =>
  a.control.stack.localeCompare(b.control.stack) || a.control.job.localeCompare(b.control.job));
assert.equal(rows.length, 36);
for (const row of rows) assert(row.control && row.release);
assert.equal(new Set(rows.map(r => r.control.stack + "/" + r.control.job)).size, 36);
const held = rows.filter(row => !row.early);
assert.equal(new Set(held.map(r => r.control.stack)).size, 12);
for (const job of ["signin", "api", "repair"]) {
  assert.equal(held.filter(row => row.control.job === job).length, 4);
  assert.equal(rows.filter(row => row.control.job === job).length, 12);
}
const passed = (set, key) => set.filter(row => row[key]?.pass).length;
const mark = r => !r ? "held" : r.pass ? "pass" : "fail";
console.log("| Stack | Task | Early plugin | Release plugin | No plugin |");
console.log("|---|---|---|---|---|");
for (const { early, release, control } of rows) {
  console.log("|", control.stack, "|", control.job, "|", mark(early), "|", mark(release), "|", mark(control), "|");
}
console.log("Early plugin", passed(rows, "early") + "/24", protocol.candidate);
console.log("Release plugin", passed(rows, "release") + "/36", release);
console.log("No plugin", passed(rows, "control") + "/36");
console.log("Holdout, release and control", passed(held, "release") + "/12", passed(held, "control") + "/12");
console.log("Evidence SHA-256", digest(evidence));
console.log("Release threshold", passed(rows, "release") >= 32 ? "met" : "missed");
