# Move organizations and their members

Use this after the user import, under the approved Phase B plan, for a move from
WorkOS or Better Auth. It moves organizations, who belongs to each one and their
roles. It does not move pending invitations, verified domains, single sign-on or
directory connections, teams, logos, metadata or what each custom role allows.

The agent prepares the files and rehearses with invented data. The person runs
every script on real data in their own terminal. Never ask for a key, a
connection string, an output file or an ID from them. Ask for the printed counts
only.

Members are matched by the old user ID that the import guide's steps keep on each
account, at `metadata.workos.id` or `metadata.betterAuth.id`.

## Agree the roles first

`roles.json` says what each old role becomes: `owner`, `admin`, `member`, a
role the tenant already defines, or `null` to leave it out. The key `""` covers
members who had no role. Show the person every old role and ask about each.
Never guess who becomes an `owner` or `admin`. Both can manage the
organization's members. A custom role must exist in the tenant first, and its
permissions need their own review.

```json title="identity-move/roles.json"
{
  "admin": "admin",
  "member": "member"
}
```

## Read the old organizations from WorkOS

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

export async function exportOrganizations({ token }, fetcher = fetch) {
  if (!/^[\x21-\x7e]+$/.test(token ?? "")) throw new Error("Export stopped: WORKOS_API_KEY is missing or has a space or line break in it");
  const all = async (route, query = {}) => {
    const rows = [];
    for (let after; ;) {
      const search = new URLSearchParams({ ...query, limit: String(PAGE), order: "asc", ...(after ? { after } : {}) });
      const page = await read(fetcher, "https://api.workos.com/" + route + "?" + search, token);
      rows.push(...page.data);
      if (!page.list_metadata.after) return rows;
      after = page.list_metadata.after;
    }
  };
  const organizations = [];
  const used = new Set();
  const slugFor = (id, name) => {
    const base = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 80).replace(/^-|-$/g, "");
    const slug = base && !used.has(base) ? base : (base || "organization") + "-" + id.slice(-6).toLowerCase();
    used.add(slug);
    return slug;
  };
  for (const { id, name } of await all("organizations")) {
    const members = await all("user_management/organization_memberships", { organization_id: id });
    organizations.push({
      id, slug: slugFor(id, name), name, members: members.filter(({ status }) => status === "active").map(member => ({
        user: member.user_id,
        roles: (member.roles ?? (member.role ? [member.role] : [])).map(({ slug }) => slug),
        ...(member.directory_managed ? { fromDirectory: true } : {})
      }))
    });
  }
  return organizations;
}

if (import.meta.main) {
  try {
    const {
      WORKOS_API_KEY: token
    } = process.env;
    const organizations = await exportOrganizations({ token });
    await writeFile("old-organizations.json", JSON.stringify({ accountIdAt: ["workos", "id"], organizations }, null, 2), { flag: "wx", mode: 0o600 });
    const members = organizations.flatMap(organization => organization.members);
    console.log(JSON.stringify({
      organizations: organizations.length,
      memberships: members.length,
      fromDirectory: members.filter(member => member.fromDirectory).length,
      withoutRole: members.filter(member => member.roles.length === 0).length,
      roles: [...new Set(members.flatMap(member => member.roles))].sort()
    }));
  } catch (error) {
    console.error(error.code === "EEXIST" ? "Export stopped: old-organizations.json already exists" : error.message);
    process.exitCode = 1;
  }
}
```

The person sets `WORKOS_API_KEY`, a key that can read users and organizations in
the environment they are moving, and runs it from `identity-move` with Node.js
24.2 or later. It changes nothing at WorkOS. It writes `old-organizations.json`,
which holds organization names and user IDs, and prints the totals and every role.
Compare the totals with the old dashboard, then finish `roles.json`. WorkOS
organizations have no slug, so the script makes one from the name, and adds the
end of the old ID when two share a name. The person can change a slug in the file
before the first run. Only active memberships are in it. Deactivated and pending
ones are left out.

`fromDirectory` counts people a customer's directory added. Moved this way, they
keep access here after that company removes them. Ask the person, for each of those
organizations, whether to connect its directory in the tenant first or to move the
members and remove leavers by hand. To leave them out, delete their rows, which
carry `"fromDirectory": true`, from `old-organizations.json`.

An organization with single sign-on and no directory has the same problem, and
nothing in the file marks it. WorkOS adds members when they sign in, and a person
the company blocked at its own identity provider can still be an active member
there. Moved with an old password, they could sign in here. Have the person list
every organization with a single sign-on connection, have each company confirm its
member list, and delete the rows of everyone who left. Connecting its single
sign-on here is not enough, because other ways to sign in stay open until the
organization requires it.

## Read the old organizations from Better Auth

This reads the tables of Better Auth's organization plugin in Postgres. Another
database needs the person's own script that writes the same file.

```sql title="identity-move/export-organizations.sql"
WITH organizations AS (
  SELECT (SELECT CASE
      WHEN count(*) = 3 AND count(DISTINCT name) = 3 THEN jsonb_object_agg(name, value)
      ELSE to_jsonb(('Expected one column each for id name slug in organization, found: ' || coalesce(string_agg(key, ', '), 'none'))::integer) END
    FROM jsonb_each(to_jsonb(t)), replace(lower(key), '_', '') AS name
    WHERE name IN ('id', 'name', 'slug')) AS o
  FROM "organization" t
), members AS (
  SELECT (SELECT CASE
      WHEN count(*) = 3 AND count(DISTINCT name) = 3 THEN jsonb_object_agg(name, value)
      ELSE to_jsonb(('Expected one column each for userid organizationid role in member, found: ' || coalesce(string_agg(key, ', '), 'none'))::integer) END
    FROM jsonb_each(to_jsonb(t)), replace(lower(key), '_', '') AS name
    WHERE name IN ('userid', 'organizationid', 'role')) AS m
  FROM "member" t
), grouped AS (
  SELECT m->>'organizationid' AS organization_id,
    json_agg(json_build_object(
      'user', m->>'userid',
      'roles', array_remove(regexp_split_to_array(btrim(coalesce(m->>'role', '')), '\s*,\s*'), '')
    ) ORDER BY m->>'userid') AS people
  FROM members
  GROUP BY m->>'organizationid'
)
SELECT json_build_object(
  'accountIdAt', json_build_array('betterAuth', 'id'),
  'organizations', coalesce(json_agg(json_build_object(
    'id', o->>'id', 'slug', o->>'slug', 'name', o->>'name',
    'members', coalesce(g.people, '[]'::json)
  ) ORDER BY o->>'id'), '[]'::json)
)
FROM organizations
LEFT JOIN grouped g ON g.organization_id = o->>'id';
```

The person runs it from `identity-move` with `psql -X -v ON_ERROR_STOP=1 -qAt -f
export-organizations.sql -o old-organizations.json` and their own connection
string, leaving the password out so that `psql` asks for it. Run `umask 077` first
so that only their account can read the file. For the roles and their counts, they
run `SELECT role, count(*) FROM "member" GROUP BY role` in the same database. A
member can hold several roles, separated by commas, and each one needs its own
line in `roles.json`. Column names may be in either style, such as `userId` or
`user_id`. The query stops when one it needs is missing or is there twice. If the
app renamed a table or column, agree the change to the query first.

Compare `SELECT count(*) FROM "member"` with the people the move script counts
before `--apply`. Rows whose organization is gone are left out, and a person with
two agreed custom roles counts twice. Explain any other difference before the move.
Bans are on the user, so a banned person is refused when the members are added.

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
| `not_imported` | No account here carries their old ID. If they were never imported, import them and run again. If the import skipped them because they already had an account, an administrator adds the old ID to it as `metadata.workos.id` or `metadata.betterAuth.id`, keeping the rest of its metadata. If they were left out on purpose, such as someone blocked, leave them out. |
| `blocked_before` | They were blocked in the old service, so they get no membership. |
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
delete `old-organizations.json` and the report.
