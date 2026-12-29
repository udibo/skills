import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, expect, test, vi } from "vitest";

import { fixtureProject, readSkillDocument, runNode, stopAllProcesses, writeFileBlocks } from "../lib/fixture.ts";

const root = path.resolve(import.meta.dirname, "../..");
const skill = path.join(root, "skills/udibo-admin-cli");
const document = await readSkillDocument(skill);
const commands = [
  ["node ops/plan.mjs", '[{"index":0,"action":"would-create"}]'],
  ["node ops/check.mjs", "Public settings match"],
  ["node ops/inspect.mjs", '{"memberMfaRequired":true}'],
] as const;

afterEach(stopAllProcesses);

async function setup() {
  const project = await fixtureProject(root);
  try {
    await writeFileBlocks(project.path, document.files);
    const file = (name: string) => path.join(project.path, "ops", name);
    return {
      run: (script: string, ...args: string[]) =>
        runNode([script, ...args], { cwd: project.path, env: {}, timeoutMs: 10_000 }),
      json: async (name: string) => JSON.parse(await readFile(file(name), "utf8")),
      replace: (name: string, input: unknown) => writeFile(file(name), JSON.stringify(input)),
      module: (name: string) => import(pathToFileURL(file(name)).href),
      [Symbol.asyncDispose]: () => project[Symbol.asyncDispose](),
    };
  } catch (error) {
    await project[Symbol.asyncDispose]();
    throw error;
  }
}

test("all admin commands, sample inputs and examples are covered", () => {
  expect(document.commands.map(command => command.text)).toEqual(commands.map(([command]) => command));
  expect(document.files.map(file => file.path)).toEqual([
    "ops/proposed.json", "ops/inventory.json", "ops/plan.mjs", "ops/deploy.json",
    "ops/check.mjs", "ops/inspect.mjs", "ops/sample.json",
  ]);
});

test.each(commands)("runs %s with no configured credentials or dependency install", async (command, expected) => {
  await using project = await setup();
  const [, script] = command.split(" ");
  expect(await project.run(script!)).toEqual({
    code: 0, signal: null, timedOut: false, stdout: expected + "\n", stderr: "",
  });
  const refusal = await project.run(script!, "--apply");
  expect(refusal).toMatchObject({ code: 1, timedOut: false, stdout: "" });
}, 30_000);

test("the web profile compares both registrations and runtime settings and prints field names only", async () => {
  await using project = await setup();
  const input = await project.json("deploy.json");
  const { differences } = await project.module("check.mjs");
  expect(differences({ ...input, requestedScopes: ["profile", "openid"] })).toEqual([]);
  for (const [key, bad] of Object.entries({
    issuer: input.issuer + "/", id: "another", clientId: "another", environment: "development",
    confidential: false, credentialPresent: false, callback: input.callback + "/",
    redirectUris: [input.callback, "*"], grants: ["authorization_code", "client_credentials"],
    requestedScopes: ["openid", "openid"],
  })) {
    expect(differences({ ...input, [key]: bad })).toEqual([key]);
  }
  expect(differences({ ...input, unexpected: "private" })).toEqual(["shape"]);
  await project.replace("deploy.json", { ...input, callback: input.callback + "/" });
  expect(await project.run("ops/check.mjs")).toMatchObject({
    code: 1, timedOut: false, stdout: "", stderr: "Review callback\n",
  });
}, 20_000);

test("the machine plan stops on drift, incomplete inventory, scope expansion and authority gaps", async () => {
  await using project = await setup();
  const proposed = await project.json("proposed.json");
  const inventory = await project.json("inventory.json");
  const { plan } = await project.module("plan.mjs");
  const client = proposed.clients[0];
  const existing = { ...client, confidential: true, type: "first-party", grants: ["client_credentials"] };
  const match = { ...inventory, applications: [existing] };
  expect(plan(proposed, match)).toEqual([{ index: 0, action: "skip-and-verify" }]);
  expect(plan({ clients: [{ ...client, name: "Another worker" }, client] }, match)).toEqual([
    { index: 0, action: "would-create" }, { index: 1, action: "skip-and-verify" },
  ]);
  for (const change of [
    { name: client.name.toLowerCase() }, { environment: "production" }, { confidential: false },
    { type: "third-party" }, { grants: ["authorization_code"] }, { scopes: null },
    { scopes: [...client.scopes, "identity:users:read"] },
  ]) {
    expect(() => plan(proposed, { ...inventory, applications: [{ ...existing, ...change }] })).toThrow("Plan stopped");
  }
  for (const change of [
    { complete: false }, { canCreateMachineApplications: false }, { applications: [existing, existing] },
    { creatorScopes: ["identity:applications:write"] }, { creatorScopes: client.scopes },
  ]) {
    expect(() => plan(proposed, { ...inventory, ...change })).toThrow("Plan stopped");
  }
  for (const invalid of [
    { clients: [] }, { clients: [client, client] }, { clients: [client], users: [] },
    { clients: [{ ...client, redirectUris: [] }] }, { clients: [{ ...client, environment: "production" }] },
    { clients: [{ ...client, scopes: ["identity:applications:write"] }] },
  ]) {
    expect(() => plan(invalid, inventory)).toThrow("Plan stopped");
  }
  await project.replace("proposed.json", { clients: [client, { ...client, name: "private", unexpected: true }] });
  expect(await project.run("ops/plan.mjs")).toMatchObject({
    code: 1, timedOut: false, stdout: "", stderr: "Plan stopped\n",
  });
}, 20_000);

const now = Date.parse("2026-12-29T15:10:00.000Z");
const createdAt = "2026-12-29T15:05:00.000Z";

test("real loopback GETs query one tenant and return only the requested facts", async () => {
  await using project = await setup();
  const { inspect } = await project.module("inspect.mjs");
  const { task: { id, tenant } } = await project.json("sample.json");
  const paths: string[] = [];
  const record = { id, deletedAt: null, metadata: { hidden: "private" } };
  const prefix = "/api/identity/" + tenant + "/";
  const pages: Record<string, unknown> = {
    applications: { ...record, confidential: true, environment: "development" },
    users: { ...record, emailVerified: false, email: "reader@example.test" },
    organizations: { ...record, memberMfaRequired: true },
    "audit-events": {
      data: [{ ...record, eventType: "admin.application.create", targetId: id, createdAt }],
      hasMore: true, subjects: { hidden: "private" },
    },
  };
  await using server = createServer((req, res) => {
    paths.push(req.method + " " + req.url);
    const kind = req.url!.slice(prefix.length).split(/[/?]/)[0]!;
    res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(pages[kind]));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected loopback");
  const reader = {
    tenant,
    get: (route: string, options: RequestInit) => {
      expect(options).toMatchObject({ method: "GET", redirect: "error", cache: "no-store" });
      expect(options.signal).toBeInstanceOf(AbortSignal);
      expect(route.startsWith(prefix)).toBe(true);
      return fetch("http://127.0.0.1:" + address.port + route, options);
    },
  };
  for (const [kind, expected] of Object.entries({
    applications: { production: false, confidential: true },
    users: { emailVerified: false }, organizations: { memberMfaRequired: true },
    "audit-events": { seenOnPage: 1, more: true },
  })) {
    expect(await inspect(reader, { kind, id, tenant }, now)).toEqual(expected);
  }
  expect(paths).toEqual([
    "GET " + prefix + "applications/" + id, "GET " + prefix + "users/" + id,
    "GET " + prefix + "organizations/" + id,
    "GET " + prefix + "audit-events?targetId=" + id + "&eventType=admin.application.create&limit=5" +
      "&createdAfter=2026-12-29T15%3A00%3A00.000Z&createdBefore=2026-12-29T15%3A10%3A00.000Z",
  ]);
}, 15_000);

test("a different tenant or unsupported request cannot use the reader", async () => {
  await using project = await setup();
  const { inspect } = await project.module("inspect.mjs");
  const input = await project.json("sample.json");
  const { tenant, task } = input;
  const get = vi.fn();
  for (const change of [{ tenant: task.id }, { id: "" }, { id: task.id + "/secrets" }, { kind: "export" }]) {
    await expect(inspect({ tenant, get }, { ...task, ...change })).rejects.toThrow("Inspection stopped");
  }
  expect(get).not.toHaveBeenCalled();
  await project.replace("sample.json", { ...input, tenant: task.id });
  expect(await project.run("ops/inspect.mjs")).toMatchObject({
    code: 1, timedOut: false, stdout: "", stderr: "Inspection stopped\n",
  });
}, 20_000);

test("inspection refuses errors, stale events, wrong subjects and untyped values without leaking details or retrying", async () => {
  await using project = await setup();
  const { inspect } = await project.module("inspect.mjs");
  const { tenant, task: { id } } = await project.json("sample.json");
  const row = { id, deletedAt: null, emailVerified: true };
  const event = { targetId: id, eventType: "admin.application.create", createdAt };
  const refuse = async (kind: string, response: Response | Error) => {
    const get = vi.fn(() => {
      if (response instanceof Error) throw response;
      return response;
    });
    await expect(inspect({ tenant, get }, { kind, tenant, id }, now)).rejects.toThrow(/^Inspection stopped$/);
    expect(get).toHaveBeenCalledTimes(1);
  };
  for (const status of [301, 401, 403, 404, 429, 500]) {
    await refuse("users", Response.json({ ...row, detail: "hidden" }, { status }));
  }
  await refuse("users", new Error("hidden"));
  await refuse("users", new Response(JSON.stringify(row)));
  await refuse("users", Response.json({ ...row, deletedAt: createdAt }));
  await refuse("users", Response.json({ ...row, id: tenant }));
  await refuse("users", Response.json({ ...row, tenantId: id }));
  await refuse("users", Response.json({ ...row, emailVerified: "private" }));
  await refuse("applications", Response.json({ ...row, environment: "private", confidential: true }));
  for (const change of [{ tenantId: id }, { targetId: tenant }, { eventType: "other" }, { createdAt: new Date(now).toISOString() },
    { createdAt: new Date(now - 600_000).toISOString() }, { createdAt: "invalid" }]) {
    await refuse("audit-events", Response.json({ data: [{ ...event, ...change }], hasMore: false }));
  }
  await refuse("audit-events", Response.json({ data: Array(6).fill(event), hasMore: true }));
  await refuse("audit-events", Response.json({ data: [], hasMore: "private" }));
});
