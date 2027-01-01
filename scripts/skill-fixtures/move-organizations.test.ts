import { execFileSync } from "node:child_process";
import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { expect, test } from "vitest";

import { fileBlocks, fixtureProject, runNode, writeFileBlocks } from "../lib/fixture.ts";
import { startPostgres } from "../lib/postgres.ts";

const root = path.resolve(import.meta.dirname, "../..");
const TENANT = "ee7594bc-10a8-44e6-b69c-145a49b33faf";
const ORIGIN = "https://identity.example";
type Call = { method: string; url: URL; body: any };

async function reference(provider: string): Promise<string> {
  return readFile(path.join(root, "skills", "udibo-migrate-from-" + provider, "references/organizations.md"), "utf8");
}

async function setup(provider: string) {
  const project = await fixtureProject(root);
  await writeFileBlocks(project.path, fileBlocks(await reference(provider)));
  const dir = path.join(project.path, "identity-move");
  const load = (name: string) => import(pathToFileURL(path.join(dir, name)).href);
  return { dir, load, exporter: await load("export-organizations.mjs"), mover: await load("move-organizations.mjs"), [Symbol.asyncDispose]: () => project[Symbol.asyncDispose]() };
}

/** A tenant held in memory that answers the five Management API calls as the service documents them. */
function tenant(users: object[], organizations: any[] = []) {
  const members = new Map<string, string>();
  const tiers = ["owner", "admin", "member"];
  const calls: Call[] = [];
  let limited = true;
  const fetcher = async (url: string, init: RequestInit) => {
    const call = { method: init.method!, url: new URL(url), body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const route = call.url.pathname.replace("/api/identity/" + TENANT + "/", "");
    if (limited) {
      limited = false;
      return Response.json({}, { status: 429, headers: { "retry-after": "1" } });
    }
    if (call.method === "GET") {
      if (call.url.searchParams.get("limit") !== "100") return Response.json({}, { status: 400 });
      const rows = route === "users" ? users : organizations;
      const start = Number(call.url.searchParams.get("cursor") ?? 0);
      return Response.json({ data: rows.slice(start, start + 2), hasMore: start + 2 < rows.length, cursors: { next: String(start + 2) } });
    }
    if (route === "organizations") {
      const created = { id: "org-" + organizations.length, ...call.body };
      organizations.push(created);
      return Response.json(created, { status: 201 });
    }
    const key = route + " " + call.body.userId + " " + call.body.role;
    if (call.body.userId === "u-unproved") return Response.json({ reason: "email_unverified" }, { status: 409 });
    if (call.body.userId === "u-disabled") return Response.json({}, { status: 403 });
    const prefix = key.slice(0, key.lastIndexOf(" ") + 1);
    const satisfying = [call.body.role, ...tiers.slice(0, Math.max(0, tiers.indexOf(call.body.role)))];
    const held = satisfying.find((role) => members.has(prefix + role));
    if (held === undefined) members.set(key, call.body.role);
    return Response.json({ role: held ?? call.body.role }, { status: held === undefined ? 201 : 200 });
  };
  return { calls, members, organizations, fetcher };
}

const member = (user_id: string, role: string) => ({ id: "m-" + user_id, role, public_user_data: { user_id } });
const clerkPages: Record<string, unknown[]> = {
  "/v1/organizations": [{ id: "o1", slug: "north", name: "North" }, { id: "o2", slug: "south_side", name: "South" }],
  "/v1/organizations/o1/memberships": [member("c-ann", "org:admin"), member("c-bea", "org:member"), member("c-new", "org:member")],
  "/v1/organizations/o2/memberships": [member("c-ann", "org:member"), member("c-una", "org:member"), member("c-dan", "org:member")],
};
const clerkUser = (id: string, old: string) => ({ id, metadata: { clerk: { id: old } } });
const USERS = [
  clerkUser("u-ann", "c-ann"), clerkUser("u-bea", "c-bea"), clerkUser("u-unproved", "c-una"),
  clerkUser("u-disabled", "c-dan"), { id: "u-native", metadata: {} },
];
const ROLES = { "org:admin": "admin", "org:member": "member" };

function clerkFetch(url: string) {
  const { pathname, searchParams } = new URL(url);
  const rows = clerkPages[pathname]!;
  const offset = Number(searchParams.get("offset"));
  return Promise.resolve(Response.json({ data: rows.slice(offset, offset + Number(searchParams.get("limit"))), total_count: rows.length }));
}

test("every skill carries the same script for adding members", async () => {
  const [clerk, ...others] = await Promise.all(["clerk", "auth0", "provider"].map(async (provider) =>
    fileBlocks(await reference(provider)).find((file) => file.path.endsWith("move-organizations.mjs"))!.contents));
  for (const other of others) expect(other).toBe(clerk);
});

test("organizations and members arrive with their agreed roles, and a second run changes nothing", async () => {
  await using project = await setup("clerk");
  const { plan, client, move, totals } = project.mover;
  const organizations = await project.exporter.exportOrganizations({ token: "t" }, clerkFetch);
  const target = tenant(USERS);
  const call = client({ origin: ORIGIN, tenant: TENANT, token: "t" }, target.fetcher, 0);
  const planned = plan({ accountIdAt: ["clerk", "id"], organizations }, ROLES);

  const preview = await move(call, planned, false);
  expect(totals(preview)).toEqual({ applied: false, complete: true, organizations: { would_create: 2 }, people: { would_add: 5, not_imported: 1 } });
  expect(target.calls.filter(({ method }) => method !== "GET")).toEqual([]);

  const first = await move(call, planned, true);
  expect(totals(first)).toEqual({
    applied: true, complete: true, organizations: { created: 2 },
    people: { added: 3, not_imported: 1, email_unverified: 1, refused_403: 1 },
  });
  expect(target.organizations).toEqual([
    { id: "org-0", slug: "north", name: "North", metadata: { oldOrganizationId: "o1" } },
    { id: "org-1", slug: "south-side", name: "South", metadata: { oldOrganizationId: "o2" } },
  ]);
  expect([...target.members.keys()]).toEqual([
    "organizations/org-0/members u-ann admin", "organizations/org-0/members u-bea member", "organizations/org-1/members u-ann member",
  ]);

  expect(totals(await move(call, planned, true))).toEqual({
    applied: true, complete: true, organizations: { already_there: 2 },
    people: { already_there: 3, not_imported: 1, email_unverified: 1, refused_403: 1 },
  });
}, 20_000);

test("nobody joins an organization the script did not make, or an account whose old ID is shared", async () => {
  await using project = await setup("clerk");
  const { client, move } = project.mover;
  const target = tenant([clerkUser("u-1", "c-two"), clerkUser("u-2", "c-two")], [{ id: "theirs", slug: "north", metadata: {} }]);
  const call = client({ origin: ORIGIN, tenant: TENANT, token: "t" }, target.fetcher, 0);
  const organizations = ["north", "south"].map((slug) => ({ id: "old-" + slug, slug, name: slug, members: [{ user: "c-two", roles: ["admin"] }] }));

  const report = await move(call, { accountIdAt: ["clerk", "id"], organizations }, true);

  expect(report.organizations.map(({ result }: { result: string }) => result)).toEqual(["slug_taken", "created"]);
  expect(report.people).toEqual([
    { slug: "north", oldUser: "c-two", result: "organization_slug_taken" },
    { slug: "south", oldUser: "c-two", result: "two_accounts" },
  ]);
  expect(target.members.size).toBe(0);
});

test("the plan stops on a role nobody mapped and on two organizations sharing a slug", async () => {
  await using project = await setup("auth0");
  const { plan } = project.mover;
  const one = (slug: string, roles: string[]) => ({ id: "id-" + slug, slug, name: slug, members: [{ user: "a", roles }] });
  const accountIdAt = ["auth0", "userId"];
  expect(() => plan({ accountIdAt, organizations: [one("a", ["Boss"])] }, {})).toThrow('does not say what "Boss" becomes');
  expect(() => plan({ accountIdAt, organizations: [one("a", ["constructor"])] }, {})).toThrow("does not say what");
  expect(() => plan({ accountIdAt, organizations: [one("a_b", []), one("a-b", [])] }, { "": "member" })).toThrow("both become the slug a-b");
  const roles = { Administrator: "admin", Reader: "reader", Guest: null, "": "member", Base: "member" };
  const members = (held: string[]) => plan({ accountIdAt, organizations: [one("a", held)] }, roles).organizations[0].members[0].roles;
  expect(members(["Base", "Reader", "Administrator"])).toEqual(["admin", "reader"]);
  expect(members(["Guest"])).toEqual([]);
  expect(members([])).toEqual(["member"]);
});

test("a key that waits for approval stops the run at the first member", async () => {
  await using project = await setup("clerk");
  const { client, move } = project.mover;
  const target = tenant(USERS);
  const fetcher = (url: string, init: RequestInit) =>
    url.endsWith("/members") ? Promise.resolve(Response.json({ reason: "approval_required" }, { status: 403 })) : target.fetcher(url, init);
  const call = client({ origin: ORIGIN, tenant: TENANT, token: "t" }, fetcher, 0);
  const organizations = [{ id: "o", slug: "north", name: "North", members: [{ user: "c-ann", roles: ["member"] }] }];
  await expect(move(call, { accountIdAt: ["clerk", "id"], organizations }, true)).rejects.toThrow("approval_required");
});

test("the Auth0 export follows every page and refuses a token that cannot read roles", async () => {
  await using project = await setup("auth0");
  const { exportOrganizations } = project.exporter;
  const fetcher = (roles?: object[]) => async (url: string) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === "/api/v2/organizations") {
      return Response.json(searchParams.get("from") === "p2"
        ? { organizations: [{ id: "o2", name: "south" }] }
        : { organizations: [{ id: "o1", name: "north", display_name: "North" }], next: "p2" });
    }
    expect(searchParams.get("fields")).toBe("user_id,roles");
    return Response.json({ members: [{ user_id: "auth0|" + pathname.split("/")[4], ...(roles ? { roles } : {}) }] });
  };
  const access = { token: "t", domain: "example.us.auth0.com" };
  expect(await exportOrganizations(access, fetcher([{ id: "r", name: "Administrator" }]))).toEqual([
    { id: "o1", slug: "north", name: "North", members: [{ user: "auth0|o1", roles: ["Administrator"] }] },
    { id: "o2", slug: "south", name: "south", members: [{ user: "auth0|o2", roles: ["Administrator"] }] },
  ]);
  await expect(exportOrganizations(access, fetcher())).rejects.toThrow("read:organization_member_roles");
  await expect(exportOrganizations({ token: "t", domain: "evil.example/x" }, fetcher([]))).rejects.toThrow("bare host name");
});

test("the Clerk export stops when the list changed while it was read", async () => {
  await using project = await setup("clerk");
  const fetcher = async () => Response.json({ data: [], total_count: 1 });
  await expect(project.exporter.exportOrganizations({ token: "t" }, fetcher)).rejects.toThrow("changed while it was read");
});

test("the Clerk export reads every page and marks people who were blocked there", async () => {
  await using project = await setup("clerk");
  const rows = Array.from({ length: 201 }, (_, index) => ({
    id: "m" + index, role: "org:member",
    public_user_data: { user_id: "c" + index, banned: index === 0, deprovisioned: index === 200 },
  }));
  let pages = 0;
  const fetcher = async (url: string) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname === "/v1/organizations") return Response.json({ data: [{ id: "o1", slug: "north", name: "North" }], total_count: 1 });
    pages += 1;
    const offset = Number(searchParams.get("offset"));
    return Response.json({ data: rows.slice(offset, offset + Number(searchParams.get("limit"))), total_count: rows.length });
  };
  const [{ members }] = await project.exporter.exportOrganizations({ token: "t" }, fetcher);
  expect(pages).toBe(3);
  expect(members).toHaveLength(201);
  expect(members.filter((person: { blocked?: boolean }) => person.blocked).map((person: { user: string }) => person.user)).toEqual(["c0", "c200"]);
});

const people = (id: string, slug: string, ...members: [string, string][]) =>
  ({ id, slug, name: slug, members: members.map(([user, role]) => ({ user, roles: [role] })) });
const SAME = { admin: "admin", member: "member" };

test("a renamed organization is found by its old ID, and one made twice is left alone", async () => {
  await using project = await setup("clerk");
  const { plan, client, move } = project.mover;
  const target = tenant(USERS);
  const call = client({ origin: ORIGIN, tenant: TENANT, token: "t" }, target.fetcher, 0);
  const run = (slug: string) => move(call, plan({ accountIdAt: ["clerk", "id"], organizations: [people("o1", slug, ["c-ann", "member"])] }, SAME), true);

  await run("north");
  expect((await run("north-inc")).organizations[0].result).toBe("already_there");
  expect(target.organizations).toHaveLength(1);

  target.organizations.push({ id: "org-copy", slug: "copy", metadata: { oldOrganizationId: "o1" } });
  const report = await run("north");
  expect(report.organizations[0].result).toBe("made_twice");
  expect(report.people).toEqual([{ slug: "north", oldUser: "c-ann", result: "organization_made_twice" }]);
});

test("a demotion in the old service is reported, because the script lowers nobody", async () => {
  await using project = await setup("clerk");
  const { plan, client, move } = project.mover;
  const target = tenant(USERS);
  const call = client({ origin: ORIGIN, tenant: TENANT, token: "t" }, target.fetcher, 0);
  const run = (role: string) => move(call, plan({ accountIdAt: ["clerk", "id"], organizations: [people("o1", "north", ["c-ann", role])] }, SAME), true);
  await run("admin");
  expect((await run("member")).people).toEqual([{ slug: "north", oldUser: "c-ann", role: "member", holds: "admin", result: "holds_higher_role" }]);
});

test("someone blocked in the old service gets no membership", async () => {
  await using project = await setup("clerk");
  const { plan, client, move } = project.mover;
  const target = tenant(USERS);
  const call = client({ origin: ORIGIN, tenant: TENANT, token: "t" }, target.fetcher, 0);
  const organizations = [{ id: "o1", slug: "north", name: "North", members: [{ user: "c-ann", roles: ["member"], blocked: true }] }];
  const report = await move(call, plan({ accountIdAt: ["clerk", "id"], organizations }, SAME), true);
  expect(report.people).toEqual([{ slug: "north", oldUser: "c-ann", result: "blocked_before" }]);
  expect(target.members.size).toBe(0);
});

test("the plan refuses a name or slug the tenant would refuse", async () => {
  await using project = await setup("clerk");
  const { plan } = project.mover;
  const named = (slug: string, name: string) => () => plan({ accountIdAt: ["clerk", "id"], organizations: [{ id: "o1", slug, name, members: [] }] }, {});
  expect(named("north", "n".repeat(101))).toThrow("a name of at most 100 characters");
  expect(named("north", "n".repeat(100))).not.toThrow();
  expect(named(TENANT, "North")).toThrow("a short slug");
  expect(named("___", "North")).toThrow("a short slug");
});

test("the run stops, keeping what it already did in the report, when the service refuses it", async () => {
  await using project = await setup("clerk");
  const { plan, client, move, emptyReport } = project.mover;
  const planned = plan({ accountIdAt: ["clerk", "id"], organizations: [people("o1", "north", ["c-ann", "member"], ["c-bea", "member"])] }, SAME);
  const attempt = async (refuse: (url: string, init: RequestInit, count: number) => Response | undefined) => {
    const target = tenant(USERS);
    let adds = 0;
    const fetcher = async (url: string, init: RequestInit) => {
      if (url.endsWith("/members")) adds += 1;
      return refuse(url, init, adds) ?? target.fetcher(url, init);
    };
    const report = emptyReport(true);
    const error = await move(client({ origin: ORIGIN, tenant: TENANT, token: "t" }, fetcher, 0), planned, true, report).catch((reason: Error) => reason.message);
    return { error, report, target };
  };
  const unauthorized = await attempt((url, _init, adds) => url.endsWith("/members") && adds === 2 ? Response.json({}, { status: 401 }) : undefined);
  expect(unauthorized.error).toBe("Move stopped: the key was refused (401)");
  expect(unauthorized.report).toMatchObject({ complete: false, people: [{ oldUser: "c-ann", result: "added" }] });
  const creating = (status: number) => (url: string, init: RequestInit) =>
    init.method === "POST" && url.endsWith("/organizations") ? Response.json({}, { status }) : undefined;
  expect((await attempt(creating(403))).error).toContain("may not create organizations");
  const refused = await attempt(creating(409));
  expect(refused.report.organizations).toEqual([{ slug: "north", oldId: "o1", result: "refused", status: 409 }]);
  expect(refused.report.people.map(({ result }: { result: string }) => result)).toEqual(["organization_refused", "organization_refused"]);
  expect((await attempt((url) => url.includes("/users?") ? Response.json({}, { status: 403 }) : undefined)).error).toContain("reading users answered 403");
}, 20_000);

test("an Auth0 export prepared for conversion keeps the ID that members are matched by", async () => {
  await using project = await setup("auth0");
  const { keepUserIds } = await project.load("keep-user-ids.mjs");
  const users = [{ user_id: "auth0|1", app_metadata: { plan: "pro" } }, { user_id: "github|2" }, { user_id: "auth0|3", app_metadata: { auth0: "own" } }];
  const expected = [
    { plan: "pro", auth0: { userId: "auth0|1" } }, { auth0: { userId: "github|2" } },
    { auth0: { userId: "auth0|3", appMetadata: { auth0: "own" } } },
  ];
  const kept = JSON.parse(keepUserIds(JSON.stringify(users)));
  expect(kept.map((user: { app_metadata: object }) => user.app_metadata)).toEqual(expected);
  expect(keepUserIds(users.map((user) => JSON.stringify(user)).join("\n")).trim().split("\n").map((line: string) => JSON.parse(line))).toEqual(kept);
  expect(() => keepUserIds('[{"email":"a@example.test"}]')).toThrow("no user_id");

  const { client, move, plan } = project.mover;
  const planned = plan({ accountIdAt: ["auth0", "userId"], organizations: [people("o1", "north", ["auth0|1", "member"])] }, SAME);
  const arrive = (metadata: object) => {
    const target = tenant([{ id: "u-1", metadata }]);
    return move(client({ origin: ORIGIN, tenant: TENANT, token: "t" }, target.fetcher, 0), planned, true);
  };
  expect((await arrive(kept[0].app_metadata)).people[0].result).toBe("added");
  await expect(arrive({ plan: "pro" })).rejects.toThrow("no account here carries an old user ID at metadata.auth0.userId");
});

const PRELOAD = `
import { appendFileSync } from "node:fs";
globalThis.fetch = async (url, { method = "GET", redirect }) => {
  appendFileSync("calls.txt", method + " " + redirect + "\\n");
  const route = new URL(url).pathname.split("/").at(-1);
  if (route === "members" && process.env.FAIL_ADDING) throw new TypeError("fetch failed");
  if (method === "POST") return Response.json({ id: "org-1", role: "member" }, { status: 201 });
  return Response.json({ data: route === "users" ? [{ id: "u-1", metadata: { clerk: { id: "c-ann" } } }] : [], total_count: 0, hasMore: false });
};
`;

async function commandLine(project: { dir: string }, script: string, args: string[], env: Record<string, string>) {
  await writeFile(path.join(project.dir, "preload.mjs"), PRELOAD);
  return runNode(["--import", "./preload.mjs", script, ...args], { cwd: project.dir, env, timeoutMs: 10_000 });
}

test("without --apply the command changes nothing, and any other option is refused", async () => {
  await using project = await setup("clerk");
  const env = { UDIBO_ORIGIN: ORIGIN, UDIBO_TENANT_ID: TENANT, UDIBO_API_TOKEN: "fixture-key" };
  await writeFile(path.join(project.dir, "old-organizations.json"), JSON.stringify({ accountIdAt: ["clerk", "id"], organizations: [people("o1", "north", ["c-ann", "org:member"])] }));
  const calls = () => readFile(path.join(project.dir, "calls.txt"), "utf8");

  for (const args of [["--aply"], ["--apply", "--apply"]]) {
    expect(await commandLine(project, "move-organizations.mjs", args, env)).toMatchObject({ code: 1, stdout: "" });
  }
  await expect(calls()).rejects.toMatchObject({ code: "ENOENT" });

  const preview = await commandLine(project, "move-organizations.mjs", [], env);
  expect(JSON.parse(preview.stdout)).toEqual({ applied: false, complete: true, organizations: { would_create: 1 }, people: { would_add: 1 } });
  expect(await calls()).toBe("GET error\nGET error\n");

  expect(JSON.parse((await commandLine(project, "move-organizations.mjs", ["--apply"], env)).stdout)).toMatchObject({ applied: true, people: { added: 1 } });
  expect(await calls()).toBe("GET error\nGET error\nGET error\nGET error\nPOST error\nPOST error\n");
  expect((await stat(path.join(project.dir, "organizations-report.json"))).mode & 0o077).toBe(0);
}, 40_000);

test("a run cut off by the network still writes what it did, and a malformed tenant ID starts nothing", async () => {
  await using project = await setup("clerk");
  const env = { UDIBO_ORIGIN: ORIGIN, UDIBO_TENANT_ID: TENANT, UDIBO_API_TOKEN: "fixture-key", FAIL_ADDING: "1" };
  await writeFile(path.join(project.dir, "old-organizations.json"), JSON.stringify({ accountIdAt: ["clerk", "id"], organizations: [people("o1", "north", ["c-ann", "org:member"])] }));
  expect(await commandLine(project, "move-organizations.mjs", ["--apply"], { ...env, UDIBO_TENANT_ID: "../admin" })).toMatchObject({ code: 1, stdout: "" });
  await expect(readFile(path.join(project.dir, "calls.txt"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(await commandLine(project, "move-organizations.mjs", ["--apply"], env)).toMatchObject({ code: 1, stderr: "fetch failed\n" });
  expect(JSON.parse(await readFile(path.join(project.dir, "organizations-report.json"), "utf8"))).toMatchObject({ applied: true, complete: false, organizations: [{ result: "created" }] });
}, 30_000);

test("a broken key is refused before any request and never printed", async () => {
  await using project = await setup("clerk");
  await writeFile(path.join(project.dir, "old-organizations.json"), JSON.stringify({ accountIdAt: ["clerk", "id"], organizations: [] }));
  for (const key of ["fixture\nkey", "fixture key", ""]) {
    for (const script of ["move-organizations.mjs", "export-organizations.mjs"]) {
      const run = await commandLine(project, script, [], { UDIBO_ORIGIN: ORIGIN, UDIBO_TENANT_ID: TENANT, UDIBO_API_TOKEN: key, CLERK_SECRET_KEY: key });
      expect(run).toMatchObject({ code: 1, stdout: "", stderr: expect.stringContaining("is missing or has a space or line break in it") });
      expect(run.stderr).not.toContain("fixture");
    }
  }
  await expect(readFile(path.join(project.dir, "calls.txt"))).rejects.toMatchObject({ code: "ENOENT" });
}, 60_000);

test("the export never overwrites an earlier file, which may hold edits", async () => {
  await using project = await setup("clerk");
  const file = path.join(project.dir, "old-organizations.json");
  const env = { CLERK_SECRET_KEY: "fixture-key" };
  expect(JSON.parse((await commandLine(project, "export-organizations.mjs", [], env)).stdout)).toMatchObject({ memberships: 0 });
  expect((await stat(file)).mode & 0o077).toBe(0);
  await writeFile(file, "edited");
  expect(await commandLine(project, "export-organizations.mjs", [], env)).toMatchObject({ code: 1, stderr: "Export stopped: old-organizations.json already exists\n" });
  expect(await readFile(file, "utf8")).toBe("edited");
}, 30_000);

test("the script refuses an address that is not an https origin and never prints the key", async () => {
  await using project = await setup("clerk");
  await writeFile(path.join(project.dir, "old-organizations.json"), JSON.stringify({ accountIdAt: ["clerk", "id"], organizations: [] }));
  for (const origin of ["http://identity.example", "https://identity.example/path", ""]) {
    const run = await runNode(["move-organizations.mjs", "--apply"], {
      cwd: project.dir, env: { UDIBO_ORIGIN: origin, UDIBO_TENANT_ID: TENANT, UDIBO_API_TOKEN: "fixture-key" }, timeoutMs: 10_000,
    });
    expect(run).toMatchObject({ code: 1, stdout: "", stderr: "Move stopped: UDIBO_ORIGIN must be an https origin\n" });
  }
}, 20_000);

test("the WorkOS export follows every page, keeps active members only and gives each organization its own slug", async () => {
  await using project = await setup("provider");
  const rows: Record<string, { id: string; [key: string]: unknown }[]> = {
    organizations: [
      { id: "org_01AAA111", name: "Acme Inc." }, { id: "org_01BBB222", name: "ACME, Inc" },
      { id: "org_01CCC333", name: "株式会社" }, { id: "org_01DDD444", name: "Zürich Café" },
    ],
    org_01AAA111: [
      { id: "om_1", user_id: "w-ann", status: "active", directory_managed: false, role: { slug: "admin" }, roles: [{ slug: "admin" }, { slug: "billing" }] },
      { id: "om_2", user_id: "w-off", status: "inactive", directory_managed: false, role: { slug: "admin" } },
      { id: "om_3", user_id: "w-new", status: "pending", directory_managed: false, role: { slug: "admin" } },
      { id: "om_4", user_id: "w-dir", status: "active", directory_managed: true, role: { slug: "member" } },
    ],
  };
  const fetcher = async (url: string) => {
    const { origin, pathname, searchParams } = new URL(url);
    expect(origin).toBe("https://api.workos.com");
    const own = rows[pathname === "/organizations" ? "organizations" : searchParams.get("organization_id")!] ?? [];
    const start = searchParams.has("after") ? own.findIndex(({ id }) => id === searchParams.get("after")) + 1 : 0;
    const data = own.slice(start, start + 3);
    return Response.json({ data, list_metadata: { before: null, after: start + 3 < own.length ? data.at(-1)!.id : null } });
  };
  const organizations = await project.exporter.exportOrganizations({ token: "t" }, fetcher);
  expect(organizations.map(({ id, slug }: { id: string; slug: string }) => [id, slug])).toEqual([
    ["org_01AAA111", "acme-inc"], ["org_01BBB222", "acme-inc-bbb222"],
    ["org_01CCC333", "organization-ccc333"], ["org_01DDD444", "zurich-cafe"],
  ]);
  expect(organizations[0].members).toEqual([
    { user: "w-ann", roles: ["admin", "billing"] }, { user: "w-dir", roles: ["member"], fromDirectory: true },
  ]);

  const { plan, client, move, totals } = project.mover;
  const target = tenant([{ id: "u-ann", metadata: { workos: { id: "w-ann" } } }]);
  const planned = plan({ accountIdAt: ["workos", "id"], organizations }, { admin: "admin", billing: null, member: "member" });
  const report = await move(client({ origin: ORIGIN, tenant: TENANT, token: "t" }, target.fetcher, 0), planned, true);
  expect(totals(report)).toMatchObject({ organizations: { created: 4 }, people: { added: 1, not_imported: 1 } });
}, 20_000);

test.each([
  ["Better Auth's own", '"userId"', '"organizationId"'],
  ["snake case", "user_id", "organization_id"],
])("the Better Auth query writes the file the move script reads, with %s column names", async (_style, userId, organizationId) => {
  await using project = await setup("provider");
  await using postgres = await startPostgres();
  const psql = (...args: string[]) => execFileSync("psql", ["-X", "-v", "ON_ERROR_STOP=1", "-qAt", ...args, postgres.url], { cwd: project.dir, encoding: "utf8" });
  psql("-c", `
    CREATE TABLE "organization" (id text PRIMARY KEY, name text, slug text, logo text, metadata text);
    CREATE TABLE "member" (id text PRIMARY KEY, ${userId} text, ${organizationId} text, role text);`);
  psql("-f", "export-organizations.sql", "-o", "old-organizations.json");
  const exported = async () => JSON.parse(await readFile(path.join(project.dir, "old-organizations.json"), "utf8"));
  expect(await exported()).toEqual({ accountIdAt: ["betterAuth", "id"], organizations: [] });

  psql("-c", `
    INSERT INTO "organization" VALUES ('o1', 'North "1"', 'north', NULL, '{}'), ('o2', 'Empty', 'empty', NULL, NULL);
    INSERT INTO "member" VALUES ('m1', 'b-ann', 'o1', 'owner'), ('m2', 'b-bea', 'o1', 'admin, project manager'), ('m3', 'b-none', 'o1', NULL);`);
  psql("-f", "export-organizations.sql", "-o", "old-organizations.json");
  const old = await exported();
  expect(old.organizations).toEqual([
    { id: "o1", slug: "north", name: 'North "1"', members: [
      { user: "b-ann", roles: ["owner"] }, { user: "b-bea", roles: ["admin", "project manager"] }, { user: "b-none", roles: [] },
    ] },
    { id: "o2", slug: "empty", name: "Empty", members: [] },
  ]);

  const { plan, client, move } = project.mover;
  const target = tenant([{ id: "u-ann", metadata: { betterAuth: { id: "b-ann" } } }, { id: "u-bea", metadata: { betterAuth: { id: "b-bea" } } }]);
  await move(client({ origin: ORIGIN, tenant: TENANT, token: "t" }, target.fetcher, 0), plan(old, { owner: "owner", admin: "admin", "project manager": null, "": "member" }), true);
  expect([...target.members.keys()]).toEqual(["organizations/org-0/members u-ann owner", "organizations/org-0/members u-bea admin"]);
}, 90_000);

test.each([
  ["there twice", 'ADD COLUMN user_id text DEFAULT \'b-eve\''],
  ["missing", 'RENAME COLUMN "organizationId" TO tenant_id'],
])("the Better Auth query stops when a column it needs is %s, so nobody joins by mistake or is dropped", async (_case, change) => {
  await using project = await setup("provider");
  await using postgres = await startPostgres();
  const psql = (...args: string[]) => execFileSync("psql", ["-X", "-v", "ON_ERROR_STOP=1", "-qAt", ...args, postgres.url], { cwd: project.dir, encoding: "utf8", stdio: "pipe" });
  psql("-c", `
    CREATE TABLE "organization" (id text, name text, slug text);
    CREATE TABLE "member" (id text, "userId" text, "organizationId" text, role text);
    INSERT INTO "organization" VALUES ('o1', 'North', 'north');
    INSERT INTO "member" VALUES ('m1', 'b-ann', 'o1', 'owner');
    ALTER TABLE "member" ${change};`);
  expect(() => psql("-f", "export-organizations.sql", "-o", "old-organizations.json")).toThrow("Expected one column each for userid organizationid role in member");
}, 90_000);
