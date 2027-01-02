import { execFileSync } from "node:child_process";
import { cp, readFile, symlink } from "node:fs/promises";
import path from "node:path";
import { afterEach, expect, test } from "vitest";

import example from "../../test/fixtures/migration-examples/clerk-react-router.json" with { type: "json" };
import { fixtureProject, packagePins, readSkillDocument, runNode, stopAllProcesses, writeFileBlocks } from "../lib/fixture.ts";

const root = path.resolve(import.meta.dirname, "../..");
const baseline = path.join(root, ".cache/migration-examples/clerk-react-router");
const target = baseline + "-skill-target";
const skillDir = path.join(root, "skills/udibo-migrate-from-clerk");
const steps = example.steps;
const upstream = steps["step-0-upstream"];
const adoption = steps["step-1-udibo-package"];
const destination = steps["step-2-udibo-idp"];
const document = await readSkillDocument(skillDir);
const skill = { ...document, files: document.files.filter(file => !file.path.startsWith("identity-move/")) };
const markdown = await readFile(path.join(skillDir, "SKILL.md"), "utf8");
const SKILL_FILES = ["server/oauth2.ts", "server/index.ts", "app/session.ts"];

// Check the complete command list before executing any command from the document.
expect(skill.commands.map(command => command.text)).toEqual([
  "npm install --save-exact @udibo/oauth2@0.137.1 hono@4.13.17 react-router-hono-server@4.1.15",
  "npm uninstall @clerk/react-router @react-router/serve",
]);

afterEach(stopAllProcesses);

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", timeout: 30_000 });
}

function cloneStep(dir: string, step: string): void {
  git(root, "clone", "--quiet", "--local", "--no-checkout", baseline, dir);
  git(dir, "checkout", "--quiet", "--detach", step);
}

test("the inventory and both approval stops precede the actions they govern", () => {
  const text = markdown.replace(/\s+/g, " ");
  const gates = [
    "### Approval",
    "Get the person's approval before installing anything or editing files.",
    "## Phase A: adopt the package against Clerk",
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
  for (const { line } of [...skill.commands, ...skill.files]) {
    expect(line).toBeGreaterThan(lines.indexOf(gates[2]!) + 1);
    expect(line).toBeLessThan(lines.indexOf(gates[3]!) + 1);
  }
});

test("the SDK replacements in the skill match the upstream and adoption trees", () => {
  const rows = markdown.split("\n").filter(line => line.startsWith("| "));
  for (const [file, before, after] of [
    ["app/root.tsx", "clerkMiddleware", "bff.readSession"],
    ["app/root.tsx", "rootAuthLoader", "sessionContext"],
    ["app/root.tsx", "ClerkProvider", "OAuth2Provider"],
    ["app/root.tsx", "SignInButton", "login"],
    ["app/root.tsx", "UserButton", "logout"],
    ["app/routes/home.tsx", "useUser", "useOAuth2"],
    ["app/routes/profile.tsx", "getAuth", "sessionContext"],
  ] as const) {
    expect(git(baseline, "show", `${upstream}:${file}`)).toContain(before);
    const adopted = file === "app/root.tsx" && after === "bff.readSession" ? "server/index.ts" : file;
    expect(git(baseline, "show", `${adoption}:${adopted}`)).toContain(after);
    expect(rows.some(row => row.split("|")[1]?.includes(before) && row.split("|")[2]?.includes(after))).toBe(true);
  }
  expect(skill.files.map(file => file.path)).toEqual(SKILL_FILES);
  for (const file of skill.files.slice(1)) {
    expect(file.contents).toBe(git(baseline, "show", `${adoption}:${file.path}`));
  }
});

test("the issuer change touches no application code", () => {
  expect(git(baseline, "diff", "--name-only", adoption, destination, "--", "app", "server", "vite.config.ts", "tsconfig.json")).toBe("");
});

test("the skill installs what the adopted app depends on and removes Clerk's SDK", async () => {
  const before = JSON.parse(git(baseline, "show", `${upstream}:package.json`));
  const after = JSON.parse(await readFile(path.join(target, "package.json"), "utf8"));
  expect(after.scripts.start).toBe("node ./build/server/index.js");
  expect(markdown).toContain(`"start": "${after.scripts.start}"`);
  for (const pin of packagePins(skill.commands[0]!)) expect(after.dependencies[pin.name]).toBe(pin.version);
  for (const removed of skill.commands[1]!.text.split(" ").slice(2)) {
    expect(before.dependencies).toHaveProperty(removed);
    expect(after.dependencies).not.toHaveProperty(removed);
  }
});

// The example owns the reference edits for the prose instructions and its browser suite; the server module, the
// Hono entry and the session context come from the skill's fences. The target is the example's tested main, with the
// skill's OAuth2 and Hono versions applied to its lockfile.
async function adoptPackage(dir: string): Promise<void> {
  cloneStep(dir, upstream);
  const patch = git(dir, "diff", "--binary", upstream, adoption, "--", "app", "vite.config.ts", "tsconfig.json", ".env.example");
  execFileSync("git", ["apply", "-"], { cwd: dir, input: patch, timeout: 30_000 });
  await writeFileBlocks(dir, skill.files);
  for (const name of ["package.json", "package-lock.json", "playwright.config.ts", "e2e"]) {
    await cp(path.join(target, name), path.join(dir, name), { recursive: true, force: true });
  }
  await symlink(path.join(target, "node_modules"), path.join(dir, "node_modules"), "junction");
}

test("the adopted app signs in through a local identity provider with the skill's server module", async () => {
  await using project = await fixtureProject(root);
  const dir = project.path;
  await adoptPackage(dir);
  const typecheck = await runNode(["node_modules/@react-router/dev/bin.cjs", "typegen"], { cwd: dir, timeoutMs: 60_000 });
  expect(typecheck.code, typecheck.stdout + typecheck.stderr).toBe(0);
  const tsc = await runNode(["node_modules/typescript/bin/tsc"], { cwd: dir, timeoutMs: 120_000 });
  expect(tsc.code, tsc.stdout + tsc.stderr).toBe(0);

  const result = await runNode(
    ["node_modules/@playwright/test/cli.js", "test", "--workers=1", "--forbid-only", "--reporter=list", "--trace=off"],
    {
      cwd: dir,
      timeoutMs: 240_000,
      env: { ...process.env, CI: "1", E2E_PROVIDER: "local", PORT: "3010", E2E_IDP_PORT: "9420", npm_config_offline: "true" },
    },
  );
  expect(result.code, result.stdout + result.stderr).toBe(0);
  expect(result.stdout).toMatch(/8 passed/);
}, 390_000);

test("the hosted path has the person import Clerk's own two files without a converter", () => {
  const text = markdown.replace(/\s+/g, " ");
  const hosted = text.slice(text.indexOf("### Hosted path: connect a tenant"), text.indexOf("### Your own authorization server"));
  expect(hosted).toContain("You never run any part of an import, export, preview and status included.");
  expect(hosted).toContain("https://www.udibo.com/docs/identity/user-import#clerk-exports");
  expect(hosted).toContain("Never ask for either file, its contents or the Clerk secret key.");
  expect(hosted).toContain("It imports anyone banned, locked or deprovisioned as disabled.");
  expect(hosted).toContain("Resolve each blocked person who is skipped, refused or left out before confirming.");
  expect(hosted).toContain("new export time and **Review changes to existing accounts only**");
  expect(hosted).toContain("The page ignores a `hadSecondFactor` or `disabled` column added to the CSV.");
  expect(hosted).toContain("Do not convert the files with the example's converter script, at any version.");
});
