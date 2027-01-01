import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { expect, test } from "vitest";

import { fileBlocks, fixtureProject, runNode, writeFileBlocks } from "../lib/fixture.ts";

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
  return { dir, exporter: await load("export-organizations.mjs"), mover: await load("move-organizations.mjs"), [Symbol.asyncDispose]: () => project[Symbol.asyncDispose]() };
}

/** A tenant held in memory that answers the five Management API calls as the service documents them. */
function tenant(users: object[], organizations: any[] = []) {
  const members = new Map<string, string>();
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
    const held = members.has(key);
    members.set(key, call.body.role);
    return Response.json({}, { status: held ? 200 : 201 });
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

test("both skills carry the same script for adding members", async () => {
  const [clerk, auth0] = await Promise.all(["clerk", "auth0"].map(async (provider) =>
    fileBlocks(await reference(provider)).find((file) => file.path.endsWith("move-organizations.mjs"))!.contents));
  expect(auth0).toBe(clerk);
});

test("organizations and members arrive with their agreed roles, and a second run changes nothing", async () => {
  await using project = await setup("clerk");
  const { plan, client, move, totals } = project.mover;
  const organizations = await project.exporter.exportOrganizations({ token: "t" }, clerkFetch);
  const target = tenant(USERS);
  const call = client({ origin: ORIGIN, tenant: TENANT, token: "t" }, target.fetcher, 0);
  const planned = plan({ accountIdAt: ["clerk", "id"], organizations }, ROLES);

  const preview = await move(call, planned, false);
  expect(totals(preview)).toEqual({ applied: false, organizations: { would_create: 2 }, people: { would_add: 5, not_imported: 1 } });
  expect(target.calls.filter(({ method }) => method !== "GET")).toEqual([]);

  const first = await move(call, planned, true);
  expect(totals(first)).toEqual({
    applied: true, organizations: { created: 2 },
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
    applied: true, organizations: { already_there: 2 },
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
  expect(report.people).toEqual([{ slug: "south", oldUser: "c-two", result: "two_accounts" }]);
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
