import { execFileSync } from "node:child_process";
import { copyFile, readFile, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, expect, test } from "vitest";

import example from "../../test/fixtures/migration-examples/auth0-react.json" with { type: "json" };
import { fixtureProject, installedVersion, readSkillDocument, runNode, stopAllProcesses, writeFileBlocks } from "../lib/fixture.ts";

const root = path.resolve(import.meta.dirname, "../..");
const baseline = path.join(root, ".cache/migration-examples/auth0-react");
const target = baseline + "-skill-target";
const skillDir = path.join(root, "skills/udibo-migrate-from-auth0");
const steps = example.steps;
const upstream = steps["step-0-upstream"];
const adoption = steps["step-1-udibo-package"];
const destination = steps["step-2-udibo-idp"];
const document = await readSkillDocument(skillDir);
const skill = { ...document, files: document.files.filter(file => !file.path.startsWith("identity-move/")) };
const markdown = await readFile(path.join(skillDir, "SKILL.md"), "utf8");

// Check the complete command list before executing any command from the document.
expect(skill.commands.map(command => command.text)).toEqual([
  "npm install --save-exact @udibo/oauth2@0.137.1",
  "npm uninstall @auth0/auth0-react",
  "npm run auth0-to-udibo -- users.json plain.ndjson",
  'npm run auth0-to-udibo -- --remote-password="$AUTH0_DATABASE_CONNECTION" users.json remote.ndjson',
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
    "## Phase A: adopt the package against Auth0",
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
  for (const { line } of [...skill.commands.slice(0, 2), ...skill.files]) {
    expect(line).toBeGreaterThan(lines.indexOf(gates[2]!) + 1);
    expect(line).toBeLessThan(lines.indexOf(gates[3]!) + 1);
  }
  for (const { line } of skill.commands.slice(2)) {
    expect(line).toBeGreaterThan(lines.indexOf("### Hosted path: connect a tenant") + 1);
    expect(line).toBeLessThan(lines.indexOf("### Your own authorization server") + 1);
  }
});

test("the SDK replacements in the skill match the upstream and adoption trees", () => {
  const rows = markdown.split("\n").filter(line => line.startsWith("| "));
  for (const [file, before, after] of [
    ["src/index.jsx", "Auth0Provider", "OAuth2Provider"],
    ["src/views/Profile.jsx", "withAuthenticationRequired", "RequireAuth"],
    ["src/components/NavBar.jsx", "useAuth0", "useOAuth2"],
    ["src/views/ExternalApi.jsx", "getAccessTokenSilently", "useDirectClient"],
    ["src/views/ExternalApi.jsx", "getAccessTokenWithPopup", "login"],
  ] as const) {
    expect(git(baseline, "show", `${upstream}:${file}`)).toContain(before);
    expect(git(baseline, "show", `${adoption}:${file}`)).toContain(after);
    expect(rows.some(row => row.split("|")[1]?.includes(before) && row.split("|")[2]?.includes(after))).toBe(true);
  }
  expect(skill.files.map(file => file.path)).toEqual(["src/auth.js"]);
  expect(skill.files[0]!.contents).toBe(git(baseline, "show", `${adoption}:src/auth.js`));
});

// The example owns the reference edits for prose instructions and its real
// app, API, provider and Chromium suite. Only the client module comes from
// the skill's fence. Use the separately locked target for the registry install.
async function adoptPackage(dir: string): Promise<void> {
  cloneStep(dir, upstream);
  const patch = git(dir, "diff", "--binary", upstream, adoption, "--", ".", ":(exclude)src/auth.js",
    ":(exclude)package.json", ":(exclude)package-lock.json");
  execFileSync("git", ["apply", "-"], { cwd: dir, input: patch, timeout: 30_000 });
  await writeFileBlocks(dir, skill.files);

  const before = JSON.parse(await readFile(path.join(dir, "package.json"), "utf8"));
  const manifest = JSON.parse(await readFile(path.join(target, "package.json"), "utf8"));
  expect(before.dependencies).toHaveProperty("@auth0/auth0-react");
  expect(manifest.dependencies["@udibo/oauth2"]).toBe("0.137.1");
  expect(await installedVersion(target, "@udibo/oauth2")).toBe("0.137.1");
  // Restore the upstream SDK declaration and execute its removal against the
  // target lock. Keep the installed dependency tree in the shared checkout.
  manifest.dependencies["@auth0/auth0-react"] = before.dependencies["@auth0/auth0-react"];
  await writeFile(path.join(dir, "package.json"), JSON.stringify(manifest));
  await copyFile(path.join(target, "package-lock.json"), path.join(dir, "package-lock.json"));
  const [, ...uninstall] = skill.commands[1]!.text.split(" ");
  execFileSync("npm", uninstall, {
    cwd: dir, timeout: 30_000,
    env: { ...process.env, npm_config_offline: "true", npm_config_package_lock_only: "true", npm_config_ignore_scripts: "true", npm_config_audit: "false" },
  });
  for (const name of ["package.json", "package-lock.json"]) {
    const actual = JSON.parse(await readFile(path.join(dir, name), "utf8"));
    expect(actual).toEqual(JSON.parse(await readFile(path.join(target, name), "utf8")));
  }
  await symlink(path.join(target, "node_modules"), path.join(dir, "node_modules"), "junction");
}

async function checkBrowser(dir: string, filter?: string): Promise<void> {
  const args = ["node_modules/@playwright/test/cli.js", "test", "--workers=1", "--forbid-only", "--reporter=list"];
  if (filter) args.push("--grep", filter);
  const result = await runNode(args, {
    cwd: dir, timeoutMs: 120_000,
    env: { ...process.env, CI: "1", E2E_PROVIDER: "local", npm_config_offline: "true" },
  });
  expect(result.code, result.stdout + result.stderr).toBe(0);
  expect(result.stdout).toMatch(filter ? /2 passed/ : /7 passed/);
}

test("the adopted SPA signs in, changes issuer and returns to the original settings", async () => {
  await using project = await fixtureProject(root);
  const dir = project.path;
  await adoptPackage(dir);
  await checkBrowser(dir);

  expect(git(dir, "diff", "--name-only", adoption, destination, "--", "src", "api-server.js", "server.js",
    "vite.config.js", "package.json", "package-lock.json")).toBe("");
  git(dir, "checkout", destination, "--", "e2e", "playwright.config.mjs");
  // Change the issuer and its synthetic registration only in the example's
  // test harness. Its Playwright config passes the three settings to the app.
  const providerFile = path.join(dir, "e2e/provider.mjs");
  const seedFile = path.join(dir, "e2e/idp.json");
  const original = await readFile(providerFile, "utf8");
  const originalSeed = await readFile(seedFile, "utf8");
  const secondIssuer = original.replace('"http://127.0.0.1:9400"', '"http://127.0.0.1:9410"');
  expect(secondIssuer).not.toBe(original);
  const seed = JSON.parse(originalSeed);
  seed.clients[0].id += "-destination";
  seed.clients[0].audience += "/destination";
  await writeFile(providerFile, secondIssuer);
  await writeFile(seedFile, JSON.stringify(seed));
  await checkBrowser(dir);

  await writeFile(providerFile, original);
  await writeFile(seedFile, originalSeed);
  await checkBrowser(dir, "signing in shows|the API accepts the access token");
}, 390_000);

test("the hosted path leaves the import to the person after the records are prepared", () => {
  const text = markdown.replace(/\s+/g, " ");
  const hosted = text.slice(text.indexOf("### Hosted path: connect a tenant"), text.indexOf("### Your own authorization server"));
  const personStep = hosted.indexOf("The import itself is the person's step");
  expect(personStep).toBeGreaterThan(-1);
  expect(hosted).toContain("You never run any part of an import, upload and status included.");
  expect(hosted.indexOf("npm run auth0-to-udibo -- users.json plain.ndjson")).toBeGreaterThan(personStep);
  expect(hosted.indexOf("Hand the file to the person to upload")).toBeGreaterThan(
    hosted.indexOf("npm run auth0-to-udibo -- --remote-password"),
  );
  expect(hosted).toContain('`"disabled": true`');
  expect(hosted).toContain("check the disabled count");
  expect(hosted).not.toMatch(/Udibo runs|coordinated import/);
});

test("the pinned converter prepares passwordless and optional remote-password records", async () => {
  await using project = await fixtureProject(root);
  const dir = project.path;
  cloneStep(dir, example.converter);
  // Distinct source identities may share an email. A social subject is the
  // provider's identifier, and only an eligible database login gets a marker.
  const email = "example@example.test";
  const users = [
    { blocked: false, user_id: "auth0|123", app_metadata: { auth0: { userId: "auth0|123" } }, email, password_hash: "synthetic", identities: [{ connection: "Username-Password-Authentication", user_id: "123" }] },
    { blocked: false, user_id: "github|456", email, identities: [{ provider: "github", user_id: "456", isSocial: true }] },
    { user_id: "auth0|789", email: "blocked@example.test", blocked: true,
      identities: [{ connection: "Username-Password-Authentication", user_id: "789" }] },
  ];
  await writeFile(path.join(dir, "users.json"), JSON.stringify(users));
  const rows = [
    { email, emailVerified: false, metadata: { auth0: { userId: "auth0|123" } } },
    { email, emailVerified: false, identities: [{ provider: "github", subject: "456" }] },
    { email: "blocked@example.test", emailVerified: false, disabled: true },
  ];
  for (const remote of [false, true]) {
    const output = remote ? "remote.ndjson" : "plain.ndjson";
    const command = skill.commands[remote ? 3 : 2]!.text;
    execFileSync("sh", ["-c", command], {
      cwd: dir, timeout: 30_000, env: { ...process.env, AUTH0_DATABASE_CONNECTION: "Username-Password-Authentication" },
    });
    const records = (await readFile(path.join(dir, output), "utf8")).trim().split("\n").map(line => JSON.parse(line));
    expect(records).toEqual(remote ? [{ ...rows[0], remotePassword: { subject: "auth0|123", login: email } }, ...rows.slice(1)] : rows);
  }
  await writeFile(path.join(dir, "users.json"), JSON.stringify([{ email }]));
  expect(() => execFileSync("npm", ["run", "auth0-to-udibo", "--", "users.json", "unknown.ndjson"], { cwd: dir, stdio: "pipe" })).toThrow(/blocked or active\?/);
  await expect(readFile(path.join(dir, "unknown.ndjson"))).rejects.toMatchObject({ code: "ENOENT" });
});
