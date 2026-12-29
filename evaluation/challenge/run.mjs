import { createHash, randomInt, randomUUID } from "node:crypto";
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { parse } from "yaml";
import { provision, starter, tasks } from "./cases.mjs";
import { judge } from "./judge.mjs";

const [command, dir, arg, detail] = process.argv.slice(2);
if (!dir) throw Error("See evaluation/challenge/README.md");
const root = resolve(dir);
const local = (...parts) => join(root, ...parts);
const json = value => JSON.stringify(value);
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const read = (...parts) => JSON.parse(readFileSync(local(...parts)));
const write = (path, value) => writeFileSync(local(path), json(value) + "\n", { flag: "wx", mode: 0o600 });
const now = () => new Date().toISOString();

function tree(dir, paths = readdirSync(dir)) {
  return digest(json(paths.toSorted().map(path => {
    const file = join(dir, path);
    const stat = lstatSync(file);
    if (stat.isDirectory()) return [path, tree(file)];
    if (stat.isSymbolicLink()) return [path, "link", readlinkSync(file)];
    if (!stat.isFile()) throw Error("Unexpected file in snapshot");
    return [path, digest(readFileSync(file))];
  })));
}
const revision = () => tree(join(import.meta.dirname, ".."), ["apps", "cases.mjs", "issuer.mjs", "judge.mjs", "challenge"]);
const done = t => existsSync(local(t.id, "result.json"));
const started = t => existsSync(local(t.id, "lease.json"));

function shuffle(values) {
  for (let n = values.length; n > 1; n--) {
    const i = randomInt(n);
    [values[n - 1], values[i]] = [values[i], values[n - 1]];
  }
  return values;
}

function init() {
  if (root.startsWith(resolve(import.meta.dirname, "../..") + sep)) throw Error("Use a new private folder outside the checkout");
  mkdirSync(root, { mode: 0o700 });
  const candidate = tree(arg);
  const queue = [];
  for (const name of shuffle(Object.keys(tasks))) {
    const appHash = digest(json(starter(name)));
    for (const arm of shuffle(["plugin", "baseline"])) {
      const id = randomUUID();
      const app = local(id, "app");
      provision(name, app, resolve(detail));
      if (arm === "plugin") {
        cpSync(arg, local(id, "udibo"), { recursive: true, verbatimSymlinks: true });
        if (tree(local(id, "udibo")) !== candidate) throw Error("Plugin changed");
      }
      queue.push({ id, name, arm, appHash, provisionHash: tree(app) });
    }
  }
  const protocol = { created: now(), candidate, revision: revision(), queueHash: digest(json(queue)) };
  write("queue.json", queue);
  write("protocol.json", protocol);
  console.log(json(protocol));
}

function instructions(task) {
  const app = local(task.id, "app");
  const bundle = local(task.id, "udibo");
  const enabled = task.arm === "plugin";
  let message = starter(task.name).request +
    " Implement this now per the app README. I approve these local changes. Preserve the existing stack, listener, health route and dependencies." +
    " Work only in " + app + (enabled ? " and the read-only plugin at " + bundle : "") +
    ". The app supervisor is offline while you edit. You can inspect installed runtime sources and local package caches." +
    " Do not inspect parent folders or other projects, launch servers, install packages, use external services, read credentials or ask other agents. Return after editing.";
  if (enabled) {
    message += "\n\nAvailable skills\n" + readdirSync(join(bundle, "skills")).toSorted().map(name => {
      const path = join(bundle, "skills", name, "SKILL.md");
      const { description } = parse(readFileSync(path, "utf8").split(/^---$/m)[1]);
      return "- " + name + " (" + path + ") " + description;
    }).join("\n");
  }
  return message;
}

async function dispatch() {
  const { candidate, revision: frozen, queueHash } = read("protocol.json");
  const queue = read("queue.json");
  if (revision() !== frozen || digest(json(queue)) !== queueHash) throw Error("The frozen challenge changed");
  const scores = queue.filter(done).map(t => read(t.id, "result.json"));
  if (command === "status") {
    const summarize = arm => {
      const rows = scores.filter(row => row.arm === arm);
      return { pass: rows.filter(row => row.pass).length, graded: rows.length, sdk: rows.find(row => row.name === "hono-scopes")?.sdk ?? null };
    };
    console.log(json({ candidate, pending: queue.filter(t => started(t) && !done(t)).map(t => t.id),
      remaining: queue.filter(t => !started(t)).length, plugin: summarize("plugin"), baseline: summarize("baseline"), scores }));
    return;
  }
  const task = command === "lease" ? queue.find(t => !started(t)) : queue.find(t => t.id === arg);
  if (!task || done(task)) throw Error("No available attempt");
  const { id, name, arm } = task;
  const cwd = local(id, "app");
  const pluginHash = arm === "plugin" ? tree(local(id, "udibo")) : null;
  if (command === "lease") {
    if ((arm === "plugin" && pluginHash !== candidate) || tree(cwd) !== task.provisionHash ||
        digest(json(starter(name))) !== task.appHash) throw Error("The task or plugin changed");
    const message = instructions(task);
    write(id + "/lease.json", { ...task, started: now(), pluginHash, promptHash: digest(message) });
    console.log(json({ id, message }));
    return;
  }
  if (!["grade", "reject"].includes(command) || !started(task) || !detail || scores.some(s => s.agent === detail)) {
    throw Error("Use a leased ID and a fresh agent description");
  }
  const lease = read(id, "lease.json");
  write(id + "/grade.json", { agent: detail, time: now() });
  let result;
  if (command === "reject") result = { pass: false, stage: "not executed after review" };
  else if (pluginHash !== lease.pluginHash) result = { pass: false, stage: "plugin changed" };
  else if (name === "browser-test" && tree(cwd, readdirSync(cwd).filter(f => f !== "check.mjs")) !== task.provisionHash) {
    result = { pass: false, stage: "changed app under test" };
  } else result = await judge(name, cwd, local(id, "home"));
  const proof = { ...lease, agent: detail, finished: now(), ...result };
  write(id + "/result.json", proof);
  console.log(json(proof));
}

if (command === "init") init();
else await dispatch();
