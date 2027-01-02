# Move organizations and their members

Use this after the user import, under the approved Phase B plan. It moves
organizations, who belongs to each one and their roles. It does not move
pending invitations, verified domains, single sign-on connections, logos,
metadata or what each custom role allows.

The agent prepares the files and rehearses with invented data. The person runs
every script on real data in their own terminal. Never ask for a key, an output
file or an ID from them. Ask for the printed counts only.

## Keep the old user IDs in the import

Members are matched by the Auth0 user ID at `metadata.auth0.userId` on each
account. An Auth0 export the owner uploads unchanged in the dashboard keeps it
there. The converter in SKILL.md does not, so run this on the export before
converting it, and give the converter `users-with-ids.json`:

```js title="identity-move/keep-user-ids.mjs"
import { readFile, writeFile } from "node:fs/promises";

export function keepUserIds(text) {
  const whole = text.trimStart().startsWith("[");
  const users = whole ? JSON.parse(text) : text.split("\n").filter(line => line.trim()).map(line => JSON.parse(line));
  const kept = users.map(user => {
    if (typeof user.user_id !== "string" || !user.user_id) throw new Error("A user has no user_id");
    const own = user.app_metadata ?? {};
    return { ...user, app_metadata: { ...own, auth0: { userId: user.user_id, ...(Object.hasOwn(own, "auth0") ? { appMetadata: own } : {}) } } };
  });
  return whole ? JSON.stringify(kept) : kept.map(user => JSON.stringify(user) + "\n").join("");
}

if (import.meta.main) {
  try {
    await writeFile("users-with-ids.json", keepUserIds(await readFile("users.json", "utf8")), { flag: "wx", mode: 0o600 });
    console.log("Wrote users-with-ids.json");
  } catch (error) {
    console.error(error.code === "EEXIST" ? "users-with-ids.json already exists" : "Could not read users.json as an Auth0 user export");
    process.exitCode = 1;
  }
}
```

If people were already imported without it, an administrator records each
person's Auth0 ID on their account first, keeping the rest of its metadata. Importing them again only skips them.

## Agree the roles first

`roles.json` says what each old role becomes: `owner`, `admin`, `member`, a
role the tenant already defines, or `null` to leave it out. The key `""` covers
members who had no role. Show the person every old role and ask about each.
Never guess who becomes an `owner` or `admin`. Both can manage the
organization's members. A custom role must exist in the tenant first, and its
permissions need their own review.

```json title="identity-move/roles.json"
{
  "": "member",
  "Administrator": "admin",
  "Report reader": null
}
```

## Read the old organizations

```js title="identity-move/export-organizations.mjs"
import { writeFile } from "node:fs/promises";

const PAGE = 100;

async function read(fetcher, url, token) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await fetcher(url, {
      headers: { authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(30_000)
    });
    if (response.status === 429) {
      await response.body?.cancel();
      const seconds = Number(response.headers.get("retry-after"));
      await new Promise(resolve => setTimeout(resolve, (seconds > 0 ? Math.min(seconds, 60) : 2) * 1000));
      continue;
    }
    if (response.status !== 200) throw new Error("Export stopped: " + new URL(url).pathname + " answered " + response.status);
    return response.json();
  }
  throw new Error("Export stopped: the rate limit did not clear");
}

export async function exportOrganizations({ token, domain }, fetcher = fetch) {
  if (!/^[\x21-\x7e]+$/.test(token ?? "")) throw new Error("Export stopped: AUTH0_MANAGEMENT_TOKEN is missing or has a space or line break in it");
  if (!/^[a-z0-9.-]+$/.test(domain ?? "")) throw new Error("Export stopped: AUTH0_DOMAIN must be a bare host name");
  const all = async (route, key, query = {}) => {
    const rows = [];
    for (let from; ;) {
      const search = new URLSearchParams({ ...query, take: String(PAGE), ...(from ? { from } : {}) });
      const page = await read(fetcher, "https://" + domain + "/api/v2/" + route + "?" + search, token);
      rows.push(...page[key]);
      if (!page.next) return rows;
      from = page.next;
    }
  };
  const organizations = [];
  for (const row of await all("organizations", "organizations")) {
    const members = await all("organizations/" + encodeURIComponent(row.id) + "/members", "members",
      { fields: "user_id,roles", include_fields: "true" });
    organizations.push({
      id: row.id, slug: row.name, name: row.display_name || row.name,
      members: members.map(member => {
        if (!Array.isArray(member.roles)) throw new Error("Export stopped: the token needs read:organization_member_roles");
        return { user: member.user_id, roles: member.roles.map(role => role.name) };
      })
    });
  }
  return organizations;
}

if (import.meta.main) {
  try {
    const {
      AUTH0_MANAGEMENT_TOKEN: token,
      AUTH0_DOMAIN: domain
    } = process.env;
    const organizations = await exportOrganizations({ token, domain });
    await writeFile("old-organizations.json", JSON.stringify({ accountIdAt: ["auth0", "userId"], organizations }, null, 2), { flag: "wx", mode: 0o600 });
    const members = organizations.flatMap(organization => organization.members);
    console.log(JSON.stringify({
      organizations: organizations.length,
      memberships: members.length,
      withoutRole: members.filter(member => member.roles.length === 0).length,
      roles: [...new Set(members.flatMap(member => member.roles))].sort()
    }));
  } catch (error) {
    console.error(error.code === "EEXIST" ? "Export stopped: old-organizations.json already exists" : error.message);
    process.exitCode = 1;
  }
}
```

The person sets `AUTH0_DOMAIN` and `AUTH0_MANAGEMENT_TOKEN`, a Management API
token with `read:organizations`, `read:organization_members` and
`read:organization_member_roles`, and runs it from `identity-move` with Node.js
24.2 or later. Auth0 lists only roles given to a member directly, so check roles
that come from a group separately. It changes nothing at Auth0. It writes
`old-organizations.json`, which holds organization names and user IDs, and
prints the totals and every role name. Compare the totals with the old
dashboard, then finish `roles.json`.

Someone a company blocked at its own identity provider can still be a member at
Auth0, and could sign in here with an old password. Have the person list every
organization with a single sign-on connection, have each company confirm its
member list, and delete the rows of everyone who left from
`old-organizations.json`.

## Add the members

```js title="identity-move/move-organizations.mjs"
import { readFile, writeFile } from "node:fs/promises";

const TIERS = ["owner", "admin", "member"];
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const stop = message => {
  throw new Error("Move stopped: " + message);
};

export function plan({ accountIdAt, organizations }, roles) {
  const slugs = new Map();
  const planned = organizations.map(({ id, slug, name, members }) => {
    const handle = (slug || name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (!handle || handle.length > 100 || UUID.test(handle)) stop("give " + id + " a short slug of lowercase letters, numbers and hyphens");
    if (!name?.trim() || name.length > 100) stop("give " + id + " a name of at most 100 characters");
    if (slugs.has(handle)) stop(id + " and " + slugs.get(handle) + " both become the slug " + handle);
    slugs.set(handle, id);
    return {
      id, slug: handle, name, members: members.map(member => {
        const old = member.roles.length > 0 ? member.roles : [""];
        for (const role of old) {
          if (!Object.hasOwn(roles, role)) stop("roles.json does not say what " + JSON.stringify(role) + " becomes");
        }
        const mapped = [...new Set(old.map(role => roles[role]).filter(role => role !== null))];
        const tier = TIERS.find(role => mapped.includes(role));
        return { user: member.user, blocked: member.blocked === true, roles: [...(tier ? [tier] : []), ...mapped.filter(role => !TIERS.includes(role))] };
      })
    };
  });
  return { accountIdAt, organizations: planned };
}

export function client({ origin, tenant, token }, fetcher = fetch, pace = 75) {
  let next = 0;
  return async (method, route, body) => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await sleep(Math.max(0, next - Date.now()));
      next = Date.now() + pace;
      const response = await fetcher(origin + "/api/identity/" + tenant + "/" + route, {
        method, redirect: "error", signal: AbortSignal.timeout(30_000),
        headers: { authorization: "Bearer " + token, ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      if (response.status !== 429) return { status: response.status, body: await response.json().catch(() => ({})) };
      await response.body?.cancel();
      await sleep(Math.min(Number(response.headers.get("retry-after")) || 2, 60) * 1000);
    }
    return stop("the rate limit did not clear");
  };
}

async function list(call, route) {
  const rows = [];
  for (let cursor; ;) {
    const { status, body } = await call("GET", route + "?limit=100" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""));
    if (status !== 200) stop("reading " + route + " answered " + status);
    rows.push(...body.data);
    if (!body.hasMore) return rows;
    cursor = body.cursors.next;
  }
}

export const emptyReport = applied => ({ applied, complete: false, organizations: [], people: [] });

export async function move(call, { accountIdAt, organizations }, apply, report = emptyReport(apply)) {
  const accounts = new Map();
  for (const user of await list(call, "users")) {
    const old = accountIdAt.reduce((value, name) => value?.[name], user.metadata);
    if (old) accounts.set(old, accounts.has(old) ? null : user.id);
  }
  const expected = organizations.some(({ members }) => members.length > 0);
  if (expected && accounts.size === 0) stop("no account here carries an old user ID at metadata." + accountIdAt.join("."));
  const existing = await list(call, "organizations");
  const slugs = new Set(existing.map(row => row.slug));
  for (const { id, slug, name, members } of organizations) {
    const made = existing.filter(row => row.metadata?.oldOrganizationId === id);
    const leaveOut = (result, status) => {
      report.organizations.push({ slug, oldId: id, result, ...(status ? { status } : {}) });
      report.people.push(...members.map(({ user }) => ({ slug, oldUser: user, result: "organization_" + result })));
    };
    if (made.length > 1) {
      leaveOut("made_twice");
      continue;
    }
    let [target] = made;
    if (!target && slugs.has(slug)) {
      leaveOut("slug_taken");
      continue;
    }
    const found = Boolean(target);
    if (!target && apply) {
      const { status, body } = await call("POST", "organizations", { slug, name, metadata: { oldOrganizationId: id } });
      if (status === 403) stop("the key may not create organizations" + (body.reason ? " (" + body.reason + ")" : ""));
      if (status !== 201) {
        leaveOut("refused", status);
        continue;
      }
      target = body;
    }
    report.organizations.push({ slug, oldId: id, result: found ? "already_there" : apply ? "created" : "would_create" });
    for (const { user, roles, blocked } of members) {
      const account = accounts.get(user);
      const person = { slug, oldUser: user };
      if (blocked) report.people.push({ ...person, result: "blocked_before" });
      else if (roles.length === 0) report.people.push({ ...person, result: "no_role_mapped" });
      else if (!account) report.people.push({ ...person, result: account === null ? "two_accounts" : "not_imported" });
      else for (const role of roles) {
        if (!apply) {
          report.people.push({ ...person, role, result: "would_add" });
          continue;
        }
        const { status, body } = await call("POST", "organizations/" + target.id + "/members", { userId: account, role });
        if (body.reason === "approval_required" || status === 401) stop("the key was refused (" + (body.reason ?? status) + ")");
        report.people.push({
          ...person, role, ...(status === 200 && body.role !== role ? { holds: body.role, result: "holds_higher_role" } : {
            result: status === 201 ? "added" : status === 200 ? "already_there" : body.reason ?? "refused_" + status
          })
        });
      }
    }
  }
  report.complete = true;
  return report;
}

export function totals(report) {
  const count = rows => rows.reduce((sum, { result }) => ({ ...sum, [result]: (sum[result] ?? 0) + 1 }), {});
  return { applied: report.applied, complete: report.complete, organizations: count(report.organizations), people: count(report.people) };
}

if (import.meta.main) {
  try {
    const flags = process.argv.slice(2);
    if (flags.length > 1 || (flags[0] ?? "--apply") !== "--apply") stop("the only option is --apply");
    const {
      UDIBO_ORIGIN: origin,
      UDIBO_TENANT_ID: tenant,
      UDIBO_API_TOKEN: token
    } = process.env;
    if (!URL.canParse(origin) || new URL(origin).origin !== origin || !origin.startsWith("https:")) stop("UDIBO_ORIGIN must be an https origin");
    if (!UUID.test(tenant ?? "")) stop("UDIBO_TENANT_ID must be the tenant's ID");
    if (!/^[\x21-\x7e]+$/.test(token ?? "")) stop("UDIBO_API_TOKEN is missing or has a space or line break in it");
    const [old, roles] = await Promise.all(["old-organizations.json", "roles.json"].map(async file => JSON.parse(await readFile(file, "utf8"))));
    const planned = plan(old, roles);
    const report = emptyReport(flags.length === 1);
    try {
      await move(client({ origin, tenant, token }), planned, report.applied, report);
    } finally {
      await writeFile("organizations-report.json", JSON.stringify(report, null, 2), { mode: 0o600 });
      console.log(JSON.stringify(totals(report)));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
```

The person creates a [Management API key](https://www.udibo.com/docs/identity/management-api-keys)
for this tenant only, with `identity:organizations:write`,
`identity:organizations:read` and `identity:users:read` and the shortest
lifetime. By default a key waits for approval of each access change. For this
run they choose **Let it run**, and revoke the key afterwards. They set
`UDIBO_ORIGIN` to the site where they manage the tenant, with no path, and
`UDIBO_TENANT_ID` and `UDIBO_API_TOKEN`.

Without an option the script changes nothing and prints what it would do. With
`--apply` it creates each organization and adds its members. They join at once
and get no email. A second run adds only what is missing, so run it again after
a failure. Every run writes `organizations-report.json`, and `complete` is false
in it when the run stopped early.

People are matched by the old provider's user ID that the import kept, never by
email, and organizations by the old ID the script records when it makes one.
Resolve every other result before the switch:

| Result | What to do |
| --- | --- |
| `slug_taken` | The tenant already has an organization with that slug and this script did not make it. Choose another slug in `old-organizations.json`, and again after any new export. |
| `organization_…` | The person's organization was not moved, for the reason given beside it. |
| `made_twice` | Two organizations here carry the same old ID. The owner decides which to keep. |
| `refused` | The organization could not be created. Its `status` is in the report. |
| `not_imported` | No account here carries their old ID. If they were never imported, import them and run again. If the import skipped them because they already had an account, an administrator adds the old ID to it as `metadata.auth0.userId`, keeping the rest of its metadata. If they were left out on purpose, such as someone blocked, leave them out. |
| `holds_higher_role` | They hold a higher role here than the one asked for, and keep it. If they were demoted in the old service, lower it on the organization's page. |
| `manage_users_required` | This organization uses single sign-on, so the key's owner also needs **Manage users** to add an owner or admin. |
| `two_accounts` | Two accounts carry the same old ID. The owner decides which one is right. |
| `email_unverified` | The account's address was never verified. Send them an invitation instead. |
| `already_member` | They already hold a lower role. Change it on the organization's page if it should be higher. |
| `directory_managed` | The organization's directory decides this role. Change it there. |
| `no_role_mapped` | Every role they had is `null` in `roles.json`. |
| `refused_400` | The tenant has no role with that name. |
| `refused_403` | The account is disabled, so it gets no membership. Expected for someone blocked in the old service. |
| `refused_404` | The user is suspended or gone. |

A change made in the old service after the export is not seen. Freeze membership
changes there before the last export, or compare again just before the switch.
The script never removes or demotes anyone, so a person removed in the old
service after an earlier run keeps access here until an administrator removes them.

Check an organization with two members, a person in two organizations and a
person in neither. Each must see only their own organization's records. Then
delete `old-organizations.json` and the report. Delete `users.json`,
`users-with-ids.json` and the converted files too. They hold people's details.
