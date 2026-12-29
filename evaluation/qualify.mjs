/**
 * Schedule a distinct first-attempt cohort for a changed, final plugin.
 * Run exactly once after freeze, before leasing either arm of a holdout.
 * Keep both the original paired results and all final-build results.
 */
import { createHash, randomUUID } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const root = resolve(process.argv[2]);
const dest = join(root, "qualification");
const read = file => JSON.parse(readFileSync(join(root, file), "utf8"));
const digest = obj => createHash("sha256").update(JSON.stringify(obj)).digest("hex");
const record = (name, obj) => writeFileSync(join(dest, name), JSON.stringify(obj, null, 2) + "\n",
  { flag: "wx", mode: 0o600 });

const protocol = read("protocol.json");
const frozen = read("final.json");
assert.notEqual(frozen.candidate, protocol.candidate, "No new build to qualify.");
const development = read("development.json");
assert.equal(digest(development), protocol.development);
assert.equal(development.length, 48);
const selected = development.filter(task => task.arm === "plugin");
assert.equal(selected.length, 24);
assert.equal(new Set(selected.map(task => task.pair)).size, 24);
for (const task of development) {
  const result = read(join(task.id, "result.json"));
  assert.equal(result.taskHash, task.taskHash);
  assert.equal(result.pluginHash, task.arm === "plugin" ? protocol.candidate : null);
  assert.equal(result.pair, task.pair);
  assert.equal(typeof result.pass, "boolean");
  assert.equal(selected.find(other => other.pair === task.pair)?.taskHash, task.taskHash);
}
const attempts = selected.map(task => ({ ...task, id: randomUUID() }));
// The original run owns the only holdout. Do not open it here.
mkdirSync(dest, { mode: 0o700 });
cpSync(join(root, "final"), join(dest, "candidate"), { recursive: true, force: false, errorOnExist: true });
record("development.json", attempts);
record("protocol.json", {
  created: new Date().toISOString(), candidate: frozen.candidate, revision: protocol.revision,
  development: digest(attempts), sourceDevelopment: protocol.development, holdout: protocol.holdout,
});
console.log(dest);
