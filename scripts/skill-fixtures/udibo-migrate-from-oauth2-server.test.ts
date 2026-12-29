import { execFileSync, spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

import nodeOauth2Server from "../../test/fixtures/migration-examples/node-oauth2-server.json" with { type: "json" };
import oauth2Server from "../../test/fixtures/migration-examples/oauth2-server.json" with { type: "json" };
import { fixtureProject, readSkillDocument } from "../lib/fixture.ts";

const root = path.resolve(import.meta.dirname, "../..");
const examples = path.join(root, ".cache/migration-examples");
const patches = path.join(root, "test/fixtures/migration-examples");
const skillDir = path.join(root, "skills/udibo-migrate-from-oauth2-server");
const skill = await readSkillDocument(skillDir);
const markdown = await readFile(path.join(skillDir, "SKILL.md"), "utf8");
const commands = skill.commands.map(command => command.text);

// Check the complete command list before executing any command from the document.
expect(commands).toEqual([
  "npm install --save-exact @udibo/oauth2@0.137.1",
  "npm install --save-exact express-session@1.19.0 memorystore@1.6.8",
  "npm uninstall express-oauth-server oauth2-server @node-oauth/express-oauth-server @node-oauth/oauth2-server",
  "npm ci",
  "npm run db:setup",
  "npm test",
  'npm run export:users -- "${export_dir:?}/users.ndjson"',
  "npm run db:retire-users -- --confirm",
]);
const [, , uninstall, ci, setup, testCommand, exportUsers, retireUsers] = commands as [string, string, string, string, string, string, string, string];

type Case = {
  name: "oauth2-server" | "node-oauth2-server";
  steps: Record<string, string>;
  upstreamLibrary: string;
  database: boolean;
};

const CASES: Case[] = [
  { name: "oauth2-server", steps: oauth2Server.steps, upstreamLibrary: "express-oauth-server", database: true },
  { name: "node-oauth2-server", steps: nodeOauth2Server.steps, upstreamLibrary: "@node-oauth/express-oauth-server", database: false },
];

const OFFLINE = { npm_config_offline: "true", npm_config_audit: "false", npm_config_fund: "false", npm_config_update_notifier: "false" };

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", timeout: 30_000 });
}

function sh(command: string, cwd: string, env: NodeJS.ProcessEnv = {}, timeout = 120_000): string {
  const merged: NodeJS.ProcessEnv = { ...process.env, ...OFFLINE, ...env };
  delete merged["AUTH_ISSUER"];
  try {
    return execFileSync("sh", ["-c", command], { cwd, encoding: "utf8", timeout, env: merged });
  } catch (error) {
    const { stdout, stderr } = error as { stdout?: string; stderr?: string };
    throw new Error(`${command} failed\n${stdout ?? ""}${stderr ?? ""}`, { cause: error });
  }
}

function cloneStep(example: Case, dir: string, step: string): void {
  git(root, "clone", "--quiet", "--local", "--no-checkout", path.join(examples, example.name), dir);
  git(dir, "checkout", "--quiet", "--detach", example.steps[step]!);
}

let postgres: ChildProcess | undefined;
let postgresDir = "";
let databaseUrl = "";

async function startPostgres(): Promise<void> {
  const bin = process.env["PG_BIN"] ?? (await postgresBin());
  postgresDir = await mkdtemp(path.join(os.tmpdir(), "pg-"));
  const data = path.join(postgresDir, "data");
  execFileSync(path.join(bin, "initdb"), ["-D", data, "-A", "trust", "-U", "postgres", "--no-sync"], { stdio: "ignore", timeout: 60_000 });
  postgres = spawn(path.join(bin, "postgres"), ["-D", data, "-k", postgresDir, "-c", "listen_addresses=", "-c", "fsync=off"], { stdio: "ignore" });
  process.once("exit", () => postgres?.kill("SIGKILL"));
  databaseUrl = `postgres://postgres@/postgres?host=${encodeURIComponent(postgresDir)}`;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      execFileSync(path.join(bin, "pg_isready"), ["-h", postgresDir, "-U", "postgres"], { stdio: "ignore" });
      return;
    } catch {
      await delay(100);
    }
  }
  throw new Error("PostgreSQL did not start");
}

async function postgresBin(): Promise<string> {
  const versions = (await readdir("/usr/lib/postgresql")).sort((a, b) => Number(b) - Number(a));
  return path.join("/usr/lib/postgresql", versions[0]!, "bin");
}

beforeAll(startPostgres, 90_000);

afterAll(async () => {
  if (postgres && postgres.exitCode === null) {
    postgres.kill("SIGINT");
    await once(postgres, "exit");
  }
  if (postgresDir) await rm(postgresDir, { recursive: true, force: true });
});

test("the inventory and both approval stops precede the actions they govern", () => {
  const text = markdown.replace(/\s+/g, " ");
  const gates = [
    "### Approval",
    "Get the person's approval before installing anything or editing files.",
    "## Phase A: replace the library on the same server",
    "### Verify Phase A",
    "Phase A ends here. Stop, and do not change the issuer or any user.",
    "## Phase B: agree a separate plan",
    "wait for their approval before changing any setting, client or user.",
    "### Hosted path: connect a tenant",
    "### Your own authorization server",
    "### Migrating between authorization servers",
    "### Verify Phase B",
  ];
  let previous = -1;
  for (const gate of gates) {
    const position = text.indexOf(gate);
    expect(position, gate).toBeGreaterThan(previous);
    previous = position;
  }
  const lines = markdown.split("\n");
  const lineOf = (heading: string): number => lines.indexOf(heading) + 1;
  for (const { line } of skill.commands.slice(0, 3)) {
    expect(line).toBeGreaterThan(lineOf(gates[2]!));
    expect(line).toBeLessThan(lineOf(gates[3]!));
  }
  for (const { line } of skill.commands.slice(3)) {
    expect(line).toBeGreaterThan(lineOf("### Migrating between authorization servers"));
    expect(line).toBeLessThan(lineOf("### Verify Phase B"));
  }
  expect(skill.files).toEqual([]);
});

test("each model function the skill maps is in both upstream models, and each replacement in both adoptions", () => {
  const rows = markdown.split("\n").filter(line => line.startsWith("| `")).map(line => line.split("|").map(cell => cell.trim()));
  const mapped = (before: string, after: string): boolean =>
    rows.some(row => row[1]!.includes(before) && row[2]!.includes(after));
  for (const example of CASES) {
    const dir = path.join(examples, example.name);
    const upstream = example.steps["step-0-upstream"]!;
    const adoption = example.steps["step-1-udibo-package"]!;
    const before = git(dir, "show", `${upstream}:model.js`) + git(dir, "show", `${upstream}:index.js`);
    const after = git(dir, "show", `${adoption}:model.js`) + git(dir, "show", `${adoption}:index.js`);
    for (const [model, replacement] of [
      ["getClient", "getAuthenticated"],
      ["getAccessToken", "getToken"],
      ["getRefreshToken", "getRevokedRefreshToken"],
      ["saveToken", "exchangeCode"],
      ["saveAuthorizationCode", "authorizationCodeServiceDefaults"],
      ["authenticate()", "ExpressResourceServer"],
    ] as const) {
      expect(before, `${example.name} step 0 ${model}`).toContain(model.replace("()", ""));
      expect(after, `${example.name} step 1 ${replacement}`).toContain(replacement);
      expect(mapped(model, replacement), model).toBe(true);
    }
    expect(after).toContain("ExpressAuthorizationServer");
    expect(after).toContain("authenticateUser");
    expect(after).toContain("tokenPolicy");
    expect(after).toContain("tokenGenerator");
    expect(after).toContain("saveRefreshToken");
    expect(after).toMatch(/revokeFamily|revokeCode/);
  }
});

describe.each(CASES)("$name", (example) => {
  const adoptionTarget = path.join(examples, `${example.name}-step-1`);
  const importTarget = path.join(examples, `${example.name}-step-3`);
  const database = (): NodeJS.ProcessEnv => (example.database ? { DATABASE_URL: databaseUrl } : {});

  test("Phase A replaces the library and passes the adoption step's suite on the pinned package", async () => {
    await using project = await fixtureProject(root);
    const dir = project.path;
    const upstream = example.steps["step-0-upstream"]!;
    const adoption = example.steps["step-1-udibo-package"]!;
    cloneStep(example, dir, "step-0-upstream");
    const patch = git(dir, "diff", "--binary", upstream, adoption, "--", ".", ":(exclude)package.json", ":(exclude)package-lock.json");
    execFileSync("git", ["apply", "-"], { cwd: dir, input: patch, timeout: 30_000 });
    git(dir, "apply", "--include=index.js", path.join(patches, `${example.name}-step-1-oauth2-0.137.1.patch`));
    const entry = await readFile(path.join(dir, "index.js"), "utf8");
    expect(entry).toBe(await readFile(path.join(adoptionTarget, "index.js"), "utf8"));
    for (const setting of ["lifetimeSeconds", "accessTokenLifetimeSeconds", "refreshTokenLifetimeSeconds"]) {
      expect(entry).toContain(`${setting}: lifetime(`);
      expect(markdown).toContain(`\`${setting}\``);
    }

    const before = JSON.parse(await readFile(path.join(dir, "package.json"), "utf8"));
    const manifest = JSON.parse(await readFile(path.join(adoptionTarget, "package.json"), "utf8"));
    expect(before.dependencies).toHaveProperty(example.upstreamLibrary);
    expect(manifest.dependencies["@udibo/oauth2"]).toBe("0.137.1");
    expect(manifest.dependencies["express-session"]).toBe("1.19.0");
    if (!example.database) expect(manifest.dependencies["memorystore"]).toBe("1.6.8");
    // Restore the upstream library's declaration and run the skill's removal
    // against the adoption lock, keeping the installed tree in the shared checkout.
    manifest.dependencies[example.upstreamLibrary] = before.dependencies[example.upstreamLibrary];
    await writeFile(path.join(dir, "package.json"), JSON.stringify(manifest));
    await copyFile(path.join(adoptionTarget, "package-lock.json"), path.join(dir, "package-lock.json"));
    sh(uninstall, dir, { npm_config_package_lock_only: "true", npm_config_ignore_scripts: "true" });
    for (const name of ["package.json", "package-lock.json"]) {
      const actual = JSON.parse(await readFile(path.join(dir, name), "utf8"));
      expect(actual, name).toEqual(JSON.parse(await readFile(path.join(adoptionTarget, name), "utf8")));
    }
    await symlink(path.join(adoptionTarget, "node_modules"), path.join(dir, "node_modules"), "junction");

    if (example.database) sh("npm run db:setup", dir, database());
    const output = sh(testCommand, dir, { ...database() }, 300_000);
    expect(output).toMatch(/^(?:#|ℹ) fail 0$/m);
    expect(output).toMatch(/^(?:#|ℹ) pass [1-9]/m);
  }, 360_000);

  test("Phase B's rehearsal installs, tests and exports the synthetic users from the import step", async () => {
    await using project = await fixtureProject(root);
    const dir = project.path;
    await using exportDir = await fixtureProject(root);
    cloneStep(example, dir, "step-3-user-import");
    git(dir, "apply", path.join(patches, `${example.name}-step-3-oauth2-0.137.1.patch`));
    for (const name of ["package.json", "package-lock.json"]) {
      expect(await readFile(path.join(dir, name), "utf8")).toBe(await readFile(path.join(importTarget, name), "utf8"));
    }

    sh(ci, dir, { npm_config_ignore_scripts: "true" }, 180_000);
    if (example.database) sh(setup, dir, database());
    const output = sh(testCommand, dir, { ...database() }, 300_000);
    expect(output).toMatch(/^(?:#|ℹ) fail 0$/m);
    expect(output).toMatch(/^(?:#|ℹ) pass [1-9]/m);

    sh(exportUsers, dir, { ...database(), export_dir: exportDir.path }, 120_000);
    const records = (await readFile(path.join(exportDir.path, "users.ndjson"), "utf8")).trim().split("\n").map(line => JSON.parse(line));
    expect(records.map(record => record.username).sort()).toEqual(["alice", "bob"]);
    for (const record of records) {
      expect(Object.keys(record).sort()).toEqual(["legacyCredential", "username"]);
      expect(record.legacyCredential).toMatch(/^\$2b\$12\$/);
    }

    if (example.database) {
      const tableExists = (): string => sh(
        `node -e 'const pg=require("pg");const c=new pg.Client({connectionString:process.env.DATABASE_URL});c.connect().then(()=>c.query("SELECT to_regclass($1) IS NOT NULL AS present",["public.users"])).then(r=>{console.log(r.rows[0].present);return c.end()})'`,
        dir, database(),
      ).trim();
      expect(tableExists()).toBe("true");
      sh(retireUsers, dir, database());
      expect(tableExists()).toBe("false");
    }
  }, 600_000);
});
