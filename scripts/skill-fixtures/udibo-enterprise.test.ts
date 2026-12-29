import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { chromium } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";

import { fixtureProject, readSkillDocument, writeFileBlocks } from "../lib/fixture.ts";

const root = path.resolve(import.meta.dirname, "../..");
const source = path.join(root, "skills", "udibo-enterprise");
const document = await readSkillDocument(source);
const org = "d8a733ec-b5e6-4e2c-8d2e-6d22457ba0f5";
const south = "e2d78fef-28fe-4056-9bdf-96dc4bbf92ca";
const issuer = "https://login.example";
const binding = {
  tenant: "tenant-1", org, connection: "directory-7", id: "user-804", externalId: "employee-17",
  issuer, sub: "reader-123", reviewGroup: "group-6",
};
const full = {
  tenant: binding.tenant, org, connection: binding.connection, id: binding.id, externalId: binding.externalId,
  revision: 7, active: true, complete: true, groups: ["group-6", "group-8"],
};
const actor = {
  tenant: binding.tenant, org, issuer, sub: binding.sub, tenantBearer: randomUUID(),
  loginRevision: full.revision, loginBinding: "", portalPermission: true,
};
const pathToReview = "/account/review/" + org;
const app = "http://127.0.0.1";
const req = (id = org) => new Request(app + "/account/review/" + id, { headers: { "X-CSRF": "1" } });
type State = { revision: number; active: boolean; groups: string[]; identity: string };
type DirectoryRecord = { binding: typeof binding; state: State; fresh: boolean };
type Directory = {
  reconcile: (b: typeof binding, snapshot: typeof full, previous?: State) => State;
  canReview: (record: DirectoryRecord, user: typeof actor, organization: string) => boolean;
};
type Context = {
  actor: typeof actor | null;
  origin: string;
  readRecord: () => Promise<DirectoryRecord | null>;
  send: (url: URL, options: RequestInit) => Promise<Response>;
};
type Portal = {
  review: (request: Request, org: string, context: Context) => Promise<Response>;
};

let directory: Directory;
let portal: Portal;
let widget: string;
let withdrawalTarget: (...args: unknown[]) => string | null;
let project: Awaited<ReturnType<typeof fixtureProject>>;
beforeAll(async () => {
  project = await fixtureProject(root);
  await writeFileBlocks(project.path, document.files);
  const load = (name: string) => import(pathToFileURL(path.join(project.path, "server", name + ".mjs")).href);
  directory = await load("directory");
  actor.loginBinding = directory.reconcile(binding, full).identity;
  portal = await load("portal");
  withdrawalTarget = (await load("withdrawal")).withdrawalTarget;
  widget = await readFile(path.join(project.path, "ui/invitations.mjs"), "utf8");
});
afterAll(async () => { await project?.[Symbol.asyncDispose](); });

test("every enterprise file is replayed locally with no operator commands", async () => {
  expect(document.files.map(file => file.path)).toEqual([
    "ui/invitations.mjs", "server/portal.mjs", "server/withdrawal.mjs", "server/directory.mjs",
  ]);
  expect(document.commands).toEqual([]);
  const guide = await readFile(path.join(source, "SKILL.md"), "utf8");
  expect(guide).toMatch(/no native SAML\s+federation or SCIM endpoint/);
  expect(guide).toContain("No agent activates federation");
});

test("directory revisions keep the right employee, reject ambiguity and retain suspensions", () => {
  const { reconcile, canReview } = directory;
  const state = reconcile(binding, full);
  const record = { binding, state, fresh: true };
  expect(canReview(record, actor, org)).toBe(true);
  expect(reconcile(binding, { ...full, groups: ["group-8", "group-6", "group-8"] }, state)).toBe(state);
  expect(reconcile(binding, { ...full, revision: 5 }, state)).toBe(state);
  expect(() => reconcile(binding, { ...full, active: false }, state)).toThrow("Conflicting revision");
  expect(() => reconcile(binding, { ...full, groups: [] }, state)).toThrow("Conflicting revision");
  for (const property of ["tenant", "org", "connection", "id", "externalId"]) {
    expect(() => reconcile(binding, { ...full, [property]: "other" })).toThrow("Unresolved identity");
  }
  for (const property of ["reviewGroup", "sub", "issuer"]) {
    expect(() => reconcile({ ...binding, [property]: "other" }, full, state)).toThrow("Mapping changed");
  }
  for (const damaged of [{ complete: false }, { revision: 0 }, { revision: 1.1 }, { groups: [""] }]) {
    expect(() => reconcile(binding, { ...full, ...damaged }, state)).toThrow("Incomplete snapshot");
  }
  const transfer = reconcile(binding, { ...full, revision: 8, groups: ["owner", "group-8"] }, state);
  expect(canReview({ ...record, state: transfer }, { ...actor, loginRevision: 8 }, org)).toBe(false);
  const suspended = reconcile(binding, { ...full, revision: 9, active: false }, transfer);
  expect(reconcile(binding, full, suspended)).toBe(suspended);
  expect(canReview({ ...record, state: suspended }, { ...actor, loginRevision: 9 }, org)).toBe(false);
  const restored = reconcile(binding, { ...full, revision: 10 }, suspended);
  expect(canReview({ ...record, state: restored }, actor, org)).toBe(false);
  expect(canReview({ ...record, state: restored }, { ...actor, loginRevision: 10 }, org)).toBe(true);
  const other = { ...binding, connection: "directory-8", org: south };
  const otherState = reconcile(other, { ...full, connection: other.connection, org: south });
  const southernSession = { ...actor, org: south, loginBinding: otherState.identity };
  expect(canReview({ binding: other, state: otherState, fresh: true }, southernSession, south)).toBe(true);
  expect(canReview({ ...record, state: otherState }, actor, org)).toBe(false);
});

test("a replacement directory with the same revision requires a new sign-in", () => {
  const replacement = { ...binding, connection: "directory-9" };
  const state = directory.reconcile(replacement, { ...full, connection: replacement.connection });
  const record = { binding: replacement, state, fresh: true };
  expect(state.revision).toBe(actor.loginRevision);
  expect(directory.canReview(record, actor, org)).toBe(false);
  expect(directory.canReview(record, { ...actor, loginBinding: state.identity }, org)).toBe(true);
});

function fixture() {
  const calls: Request[] = [];
  const record = { binding, state: directory.reconcile(binding, full), fresh: true };
  const membership = { org_id: org, org_slug: "north", name: "North", roles: ["admin"] };
  const invitation = { organizationId: org, id: "offer-12", email: "unknown@example.test" };
  const pages = [
    () => Response.json({ memberships: [{ ...membership, org_id: south }], cursor: "a&b" }),
    () => Response.json({ memberships: [membership], cursor: null }),
    () => Response.json({ data: [invitation], cursors: { next: null, prev: null }, hasMore: false }),
  ];
  const context: Context = {
    actor, origin: issuer,
    readRecord: async () => record,
    send: async (url, options) => {
      calls.push(new Request(url, options));
      return pages[calls.length - 1]!();
    },
  };
  return { record, context, membership, pages, calls, invitation };
}

test.each(["owner", "admin"])("a %s sees only a boolean, after live checks using the person's own credential", async tier => {
  const { context, membership, calls } = fixture();
  membership.roles = [tier];
  const response = await portal.review(req(), org, context);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ outstanding: true });
  expect(calls.map(call => call.url)).toEqual([
    issuer + "/api/memberships", issuer + "/api/memberships?cursor=a%26b",
    issuer + "/api/organizations/" + org + "/invitations?status=outstanding&limit=1",
  ]);
  for (const call of calls) {
    expect(call.method).toBe("GET");
    expect(call.headers.get("authorization") === "Bearer " + actor.tenantBearer).toBe(true);
    expect(call.redirect).toBe("error");
    expect(call.cache).toBe("no-store");
  }
});

test("session and directory denials send no upstream requests", async () => {
  const { context, calls, record } = fixture();
  const check = async (overrides: Partial<Context>, status = 403, target = org, request = req(target)) => {
    const result = await portal.review(request, target, { ...context, ...overrides });
    expect(result.status).toBe(status);
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect(await result.text()).toBe("");
  };
  await check({ actor: null }, 401);
  await check({}, 405, org, new Request(app + pathToReview, { method: "POST" }));
  await check({}, 403, org, new Request(app + pathToReview));
  await check({}, 403, south);
  await check({ origin: "https://elsewhere.example" });
  await check({ readRecord: async () => null });
  for (const change of [
    { issuer: "https://elsewhere.example" }, { tenant: "tenant-2" }, { sub: "other" },
    { portalPermission: false }, { loginRevision: 6 }, { org: south },
  ]) await check({ actor: { ...actor, ...change } });
  record.fresh = false;
  await check({});
  expect(calls).toHaveLength(0);
});

test("no member, manager demotion, missing MFA, duplicate or invalid pages stop before invitee reads", async () => {
  for (const status of [401, 403, 404, 503]) {
    const { context, pages, calls } = fixture();
    pages[1] = () => new Response(null, { status });
    expect((await portal.review(req(), org, context)).status).toBe(status === 404 ? 403 : status);
    expect(calls).toHaveLength(2);
  }
  const manager = { org_id: org, roles: ["admin"] };
  for (const [memberships, cursor, status] of [
    [[], null, 403], [[{ ...manager, roles: ["member"] }], null, 403],
    [[{ ...manager, step_up_required: true }], null, 403],
    [[{ org_id: org, step_up_required: true }], null, 403],
    [[manager, manager], null, 403], [[manager], "a&b", 503], [[manager], undefined, 503],
  ] as const) {
    const { context, pages, calls } = fixture();
    pages[1] = () => Response.json({ memberships, cursor });
    expect((await portal.review(req(), org, context)).status).toBe(status);
    expect(calls).toHaveLength(2);
  }
});

test("revocation during a remote read and a response for a different organization return no data", async () => {
  const { context, record, pages, invitation } = fixture();
  pages[2] = () => {
    record.state = directory.reconcile(binding, { ...full, revision: 8, active: false }, record.state);
    return Response.json({ data: [invitation] });
  };
  const denied = await portal.review(req(), org, context);
  expect(denied.status).toBe(403);
  expect(await denied.text()).toBe("");
  const wrong = fixture();
  wrong.invitation.organizationId = south;
  expect((await portal.review(req(), org, wrong.context)).status).toBe(503);
});

test("a withdrawal preview binds one current member invitation to the same administrator, tenant and session", () => {
  const { record, membership, calls } = fixture();
  const now = Date.parse("2026-12-01T12:00:00Z");
  const admin = { ...actor, sessionId: randomUUID(), withdrawAllowed: true, assuranceFresh: true };
  const offer = {
    id: "c05d0837-c0d9-4554-bc7b-eb945b977238", email: "member@example.test", role: "member", organizationId: org,
    updatedAt: "2026-12-01T10:00:00Z", expiresAt: "2026-12-02T10:00:00Z", acceptedAt: null, deletedAt: null,
  };
  const confirmation = {
    ...offer, action: "withdraw", until: now + 30_000, org, tenant: actor.tenant, issuer,
    sessionId: admin.sessionId, sub: actor.sub,
  };
  expect(withdrawalTarget(admin, record, membership, confirmation, offer, now))
    .toBe("/api/organizations/" + org + "/invitations/" + offer.id);
  expect(withdrawalTarget(admin, record, membership, null, offer, now)).toBeNull();
  for (const change of [
    { action: "invite" }, { tenant: "other" }, { org: south }, { sessionId: "other" },
    { issuer: issuer + "/" }, { until: now }, { sub: "other" }, { id: south },
  ]) expect(withdrawalTarget(admin, record, membership, { ...confirmation, ...change }, offer, now)).toBeNull();
  for (const change of [
    { role: "owner" }, { organizationId: south }, { acceptedAt: offer.updatedAt },
    { deletedAt: offer.updatedAt }, { email: "other@example.test" }, { updatedAt: offer.expiresAt },
  ]) expect(withdrawalTarget(admin, record, membership, confirmation, { ...offer, ...change }, now)).toBeNull();
  for (const change of [{ assuranceFresh: false }, { withdrawAllowed: false }]) {
    expect(withdrawalTarget({ ...admin, ...change }, record, membership, confirmation, offer, now)).toBeNull();
  }
  membership.roles = ["member"];
  expect(withdrawalTarget(admin, record, membership, confirmation, offer, now)).toBeNull();
  expect(calls).toEqual([]);
});

test("the embedded widget refreshes with the keyboard and drops private status on denial, outage or logout", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ serviceWorkers: "block" });
    const outcomes: number[] = [];
    const requests: string[] = [];
    await page.route("**/*", async route => {
      const url = route.request().url();
      requests.push(url);
      if (url === app + "/") {
        return route.fulfill({
          contentType: "text/html",
          body: '<main></main><button id="logout">End session</button><script type="module">' +
            'import {showInvitations} from "/widget.mjs";' +
            'const cleanup = showInvitations(document.querySelector("main"), "' + org + '", true);' +
            'document.querySelector("#logout").onclick = cleanup;</script>',
        });
      }
      if (url === app + "/widget.mjs") return route.fulfill({ contentType: "text/javascript", body: widget });
      if (url !== app + pathToReview) return route.abort();
      const { context, membership, pages } = fixture();
      switch (outcomes.length) {
        case 1: pages[2] = () => Response.json({ data: [] }); break;
        case 2: membership.roles = ["member"]; break;
        case 3: pages[1] = () => new Response(null, { status: 503 }); break;
        case 4: context.actor = null; break;
      }
      const response = await portal.review(new Request(url, { headers: route.request().headers() }), org, context);
      outcomes.push(response.status);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
    });
    await page.goto(app);
    const button = page.getByRole("button", { name: "Check invitations" });
    for (const label of [
      "Outstanding email invitations.", "No outstanding email invitations.", "Review access denied.",
      "Invitation status unavailable.", "Sign in to review invitations.",
    ]) {
      await button.press("Enter");
      await page.getByText(label, { exact: true }).waitFor();
      expect(await page.getByRole("status").textContent()).toBe(label);
      const review = page.locator("main a");
      expect(await review.isVisible()).toBe(outcomes.length === 1);
      expect(await review.getAttribute("href")).toBe(outcomes.length === 1 ? pathToReview + "/invitations" : null);
    }
    await page.getByRole("button", { name: "End session" }).click();
    expect(await page.locator("main").innerHTML()).toBe("");
    expect(outcomes).toEqual([200, 200, 403, 503, 401]);
    expect(requests.every(url => url.startsWith(app + "/"))).toBe(true);
  } finally {
    await browser.close();
  }
}, 60_000);
