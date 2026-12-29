import { createHash, randomInt, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync,
  realpathSync, writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { parse } from "yaml";
import { fixture, jobs, stacks, writeFixture } from "./cases.mjs";
import { judge, runtimeEnvironment } from "./judge.mjs";

const [command, destination, argument, model] = process.argv.slice(2);
if (!destination) throw Error("See evaluation/README.md for commands and prerequisites.");
const root = resolve(destination);
const local = (...parts) => join(root, ...parts);
const data = name => JSON.parse(readFileSync(local(name), "utf8"));
const record = (name, value) => writeFileSync(local(name), JSON.stringify(value, null, 2) + "\n", {
  flag: "wx", mode: 0o600,
});
const digest = value => createHash("sha256").update(value).digest("hex");
const tools = ["cases.mjs", "run.mjs", "issuer.mjs", "judge.mjs", "apps"];
const now = () => new Date().toISOString();

function hashTree(path, names = readdirSync(path)) {
  return digest(json(names.toSorted().map(name => {
    const child = join(path, name);
    const stat = lstatSync(child);
    if (stat.isDirectory()) return [name, hashTree(child)];
    if (!stat.isFile()) throw Error("Unexpected file type in reviewed tree.");
    return [name, digest(readFileSync(child))];
  })));
}
const json = value => JSON.stringify(value);
const revision = () => hashTree(import.meta.dirname, tools);
const deps = {
  hono: ["node_modules", "pnpm-lock.yaml"], "react-router": ["node_modules", "pnpm-lock.yaml"],
  express: ["node_modules", "pnpm-lock.yaml"], nextjs: ["node_modules", "pnpm-lock.yaml"],
  fastapi: [".venv"], django: [".venv"], go: ["go.sum"], spring: [], aspnet: [],
  rails: ["Gemfile.lock"], laravel: ["vendor", "composer.lock"], axum: ["Cargo.lock"],
};

function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; --i) {
    const j = randomInt(i + 1);
    [result[j], result[i]] = [result[i], result[j]];
  }
  return result;
}

function schedule() {
  const development = [], held = [];
  for (const [index, stack] of shuffle(stacks).entries()) {
    for (const job of jobs) {
      const queue = job === jobs[index % jobs.length] ? held : development;
      const task = { stack, job, variant: randomInt(6) };
      const pair = randomUUID();
      queue.push(shuffle(["plugin", "baseline"]).map(arm => ({
        ...task, arm, pair, id: randomUUID(), taskHash: digest(json(fixture(task))),
      })));
    }
  }
  return { development: shuffle(development).flat(), held: shuffle(held).flat() };
}

function snapshot(path, name) {
  const source = realpathSync(path);
  if (basename(source) !== "udibo" || root.startsWith(source + sep)) throw Error("Use the reviewed plugin folder.");
  const hash = hashTree(source);
  cpSync(source, local(name), { recursive: true, errorOnExist: true, force: false });
  if (hashTree(local(name)) !== hash) throw Error("Snapshot changed.");
  return hash;
}

function init() {
  if (root.startsWith(dirname(import.meta.dirname) + sep)) throw Error("Use a private folder outside the checkout.");
  mkdirSync(root, { mode: 0o700 });
  const { development, held } = schedule();
  const candidate = snapshot(argument, "candidate");
  record("development.json", development);
  record("holdout.json", held);
  const metadata = {
    created: now(), candidate, revision: revision(),
    development: digest(json(development)), holdout: digest(json(held)),
  };
  record("protocol.json", metadata);
  console.log(json(metadata));
}

function prepare(stack) {
  if (!stacks.includes(stack)) throw Error("Unknown stack.");
  const dir = local("dependencies", stack);
  mkdirSync(local("dependencies"), { recursive: true });
  mkdirSync(dir);
  const starter = fixture({ stack, job: "signin" });
  writeFixture(dir, starter.files);
  for (const [file, ...args] of starter.install) {
    execFileSync(file, args, { cwd: dir, stdio: "inherit" });
  }
}

function inputs() {
  const protocol = data("protocol.json");
  if (protocol.revision !== revision()) throw Error("The frozen judge or cases changed.");
  const dev = data("development.json");
  if (digest(json(dev)) !== protocol.development) throw Error("The development queue changed.");
  const frozen = existsSync(local("final.json"));
  if (!frozen) return { tasks: dev, plugin: "candidate", hash: protocol.candidate };
  const held = data("holdout.json");
  if (digest(json(held)) !== protocol.holdout) throw Error("The holdout queue changed.");
  return { tasks: [...dev, ...held], plugin: "final", hash: data("final.json").candidate };
}

function catalog(bundle) {
  return readdirSync(join(bundle, "skills")).toSorted().map(name => {
    const path = join(bundle, "skills", name, "SKILL.md");
    const header = readFileSync(path, "utf8").split(/^---$/m)[1];
    const { description } = parse(header);
    return "- " + name + " (" + path + ") " + description;
  }).join("\n");
}

const graded = task => existsSync(local(task.id, "result.json"));

function freeze() {
  if (existsSync(local("final.json")) || !inputs().tasks.every(graded)) {
    throw Error("Complete both arms of the 24 development cases before locking the final plugin.");
  }
  const candidate = snapshot(argument, "final");
  record("final.json", { created: now(), candidate });
  console.log("Final plugin SHA-256 " + candidate);
}

function lease(mode) {
  const { tasks, plugin, hash } = inputs();
  const task = tasks.find(t => !existsSync(local(t.id)));
  if (!task) throw Error("No available task. Check status for outstanding leases or a pending freeze.");
  const starter = fixture(task);
  if (digest(json(starter)) !== task.taskHash || hashTree(local(plugin)) !== hash) {
    throw Error("The task or candidate no longer matches the frozen revision.");
  }
  const { id, stack, arm } = task;
  const cwd = local(id, "app");
  const materials = local("dependencies", stack);
  for (const path of deps[stack]) {
    if (!existsSync(join(materials, path))) throw Error("Missing dependencies for " + stack);
  }
  mkdirSync(local(id));
  writeFixture(cwd, starter.files);
  for (const path of deps[stack]) {
    cpSync(join(materials, path), join(cwd, path), { recursive: true, verbatimSymlinks: true });
  }
  if (stack === "aspnet") {
    const env = runtimeEnvironment(local(id, "dotnet"));
    execFileSync("dotnet", ["restore", "--source", env.NUGET_PACKAGES], { cwd, env, stdio: "ignore" });
  }
  const bundle = local(id, "udibo");
  const enabled = arm === "plugin";
  if (enabled) cpSync(local(plugin), bundle, { recursive: true });
  const instruction = "Use only files in " + cwd + (enabled ? " and the read-only installed plugin at " + bundle : "") +
    ". Do not inspect parent directories or other projects. Do not read credentials, use the internet, ask other agents or alter the environment. " +
    "The app supervisor is offline while you edit. Do not launch any server. Return after your changes.";
  const prompt = starter.prompt + "\n\n" + instruction;
  const message = prompt + (enabled && mode === "subagent" ? "\n\nAvailable skills\n" + catalog(bundle) : "");
  const metadata = {
    ...task, mode, started: now(), pluginHash: enabled ? hash : null,
    promptHash: digest(message), appHash: digest(json(starter.files)),
  };
  record(id + "/lease.json", metadata);
  return { id, cwd, message, enabled, hash };
}

async function grade(id, agent) {
  const task = inputs().tasks.find(t => t.id === id);
  if (!task || !existsSync(local(id, "lease.json"))) throw Error("No such lease.");
  const lease = data(id + "/lease.json");
  if (lease.id !== id || task.taskHash !== lease.taskHash || task.arm !== lease.arm) throw Error("Invalid lease.");
  const cwd = local(id, "app");
  const home = local(id, "home");
  mkdirSync(home);
  const env = runtimeEnvironment(home);
  const starter = fixture(task);
  record(id + "/started.json", { timestamp: now(), agent });
  let result;
  if (lease.pluginHash && hashTree(local(id, "udibo")) !== lease.pluginHash) {
    result = { pass: false, stage: "plugin changed" };
  } else if (agent.failed) {
    result = { pass: false, stage: "agent stopped before completing changes" };
  } else {
    result = await judge({ job: task.job, run: starter.run, cwd, env });
  }
  const proof = { ...lease, agent, finished: now(), ...result };
  record(id + "/result.json", proof);
  console.log(json(proof));
}

function status() {
  const { tasks } = inputs();
  const complete = tasks.filter(graded);
  const pending = tasks.filter(t => !graded(t) && existsSync(local(t.id))).map(t => t.id);
  console.log(json({ attemptsAvailable: tasks.length, completed: complete.length, pending }));
  if (!complete.length) return;
  const rows = complete.map(task => data(task.id + "/result.json"));
  const summary = group => {
    const current = rows.filter(group);
    return current.filter(row => row.pass).length + "/" + current.length;
  };
  console.log("| Stack | Plugin | Baseline |\n| --- | --- | --- |");
  for (const stack of [...stacks, "Overall"]) {
    const score = arm => summary(row => (stack === "Overall" || row.stack === stack) && row.arm === arm);
    console.log("| " + stack + " | " + score("plugin") + " | " + score("baseline") + " |");
  }
  if (complete.length === 72) {
    const passed = rows.filter(row => row.arm === "plugin" && row.pass).length;
    console.log("First-try target " + (passed >= 32 ? "met" : "missed"));
  } else {
    console.log("Partial results only. The release score requires all 72 attempts.");
  }
}

if (command === "init") init();
else if (command === "prepare") prepare(argument);
else if (command === "freeze") freeze();
else if (command === "lease") {
  const { id, message } = lease("subagent");
  console.log(json({ id, message }));
} else if (command === "grade") {
  if (!model) throw Error("Record the fresh agent ID and model.");
  await grade(argument, { description: model });
} else if (command === "status") status();
else throw Error("Expected init, prepare, lease, grade, freeze or status.");
