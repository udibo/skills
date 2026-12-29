# Read a single record from the terminal

Follow the operator boundary in SKILL.md. For a real check, the operator
uses an existing reviewed Management API client fixed to the HTTPS origin
of www.udibo.com. The tenant ID is under **Tenant → Settings → General**.
Confirm both UUIDs independently. Bind the credential and reader to that
tenant only. Use the narrowest read scope and corresponding dashboard
permission in addition to dashboard access.

| Question | GET under `/api/identity/{tenantId}/` | Scope | Permission |
| --- | --- | --- | --- |
| Is this a confidential production client? | `applications/{id}` | `identity:applications:read` | `identity.applications.read` |
| Is the email verified? | `users/{id}` | `identity:users:read` | `identity.users.read` |
| Does membership require MFA? | `organizations/{id}` | `identity:organizations:read` | `identity.organizations.read` |
| Is there an application creation event? | `audit-events` | `identity:audit-events:read` | `identity.audit.read` |

Use an operator-managed credential with a short lifetime. A tenant's
machine token belongs on that tenant's API and cannot authorize these
reads. Do not reuse dashboard cookies. Record and audit access can expose
personal data. Obtain explicit permission for each. Never fetch an entire
directory for a single check.

## Project adapter

The CLI below replays an invented response in memory. To integrate with
the operator's existing CLI, import `inspect` and provide a reviewed reader
with a trusted `tenant` and an authenticated `get(path, options)` returning
a Response. It must enforce the fixed origin, method, timeout, response
size limit and refusal of redirects. Disable tracing, retry and body logs.
Do not implement credential handling in the example. Without that reader,
leave the check to the operator in the dashboard.

```js title="ops/inspect.mjs"
import { readFile } from "node:fs/promises";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
function requireValid(ok) {
  if (!ok) throw new Error("Inspection stopped");
}

export async function inspect(reader, { tenant, kind, id }, now = Date.now()) {
  try {
    requireValid(typeof tenant === "string" && uuid.test(tenant) && reader.tenant === tenant);
    requireValid(typeof id === "string" && uuid.test(id));
    requireValid(["applications", "users", "organizations", "audit-events"].includes(kind));
    const after = now - 600_000;
    const eventType = "admin.application.create";
    const suffix = kind === "audit-events" ? "?" + new URLSearchParams({
      targetId: id, eventType, limit: "5",
      createdAfter: new Date(after).toISOString(),
      createdBefore: new Date(now).toISOString()
    }) : "/" + id;
    const response = await reader.get("/api/identity/" + tenant + "/" + kind + suffix, {
      method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5000)
    });
    requireValid(response.status === 200 && !response.redirected &&
      response.headers.get("content-type")?.split(";")[0] === "application/json");
    const row = await response.json();
    const belongs = item => !Object.hasOwn(item, "tenantId") || item.tenantId === tenant;
    requireValid(belongs(row));
    if (kind === "audit-events") {
      requireValid(Array.isArray(row.data) && row.data.length <= 5 &&
        typeof row.hasMore === "boolean" && row.data.every(event =>
          belongs(event) && event.targetId === id && event.eventType === eventType &&
          typeof event.createdAt === "string" && Date.parse(event.createdAt) > after &&
          Date.parse(event.createdAt) < now));
      return { seenOnPage: row.data.length, more: row.hasMore };
    }
    requireValid(row.id === id && row.deletedAt === null);
    if (kind === "applications") {
      requireValid(["development", "production"].includes(row.environment) &&
        typeof row.confidential === "boolean");
      return { production: row.environment === "production", confidential: row.confidential };
    }
    const flag = kind === "users" ? "emailVerified" : "memberMfaRequired";
    requireValid(typeof row[flag] === "boolean");
    return { [flag]: row[flag] };
  } catch {
    throw new Error("Inspection stopped");
  }
}

if (import.meta.main) {
  try {
    requireValid(process.argv.length === 2);
    const sample = JSON.parse(await readFile(new URL("./sample.json", import.meta.url), "utf8"));
    const fixture = { tenant: sample.tenant, get: () => Response.json(sample.record) };
    console.log(JSON.stringify(await inspect(fixture, sample.task)));
  } catch {
    console.error("Inspection stopped");
    process.exitCode = 1;
  }
}
```

```json title="ops/sample.json"
{
  "tenant": "ee7594bc-10a8-44e6-b69c-145a49b33faf",
  "task": {
    "tenant": "ee7594bc-10a8-44e6-b69c-145a49b33faf",
    "kind": "organizations",
    "id": "d6a8536f-eaca-4920-98d1-a9a26d7dd4e2"
  },
  "record": {
    "id": "d6a8536f-eaca-4920-98d1-a9a26d7dd4e2",
    "deletedAt": null,
    "memberMfaRequired": true
  }
}
```

```sh
node ops/inspect.mjs
```

Expect only `{"memberMfaRequired":true}`. A mismatched tenant must fail
before the reader runs. Test a different response ID and a 403 separately.
Never save a real response in the sample file.

The audit lookup covers **one page of up to five** creation events for the
selected application in the preceding ten minutes. An empty page cannot
establish absence. More results need a separate authorized check. A flag
such as verified email or required MFA proves neither active access nor a
recent MFA challenge.

For a 401 the operator checks authentication type and expiry. For a 403 check
scope and current role. A 404 can hide a lack of access. On 429 stop and
respect Retry-After. Do not expand access, switch tenant or follow a
response link. Report only approved fields and the observation window.
