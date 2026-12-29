# Plan create-only provisioning

Use this for a tenant that already exists. Make a dry run first. The
example covers a narrow subset of the bootstrap format, machine clients
with one organization read scope. It cannot provision browser sign-in,
grant roles, change accounts or apply the plan.

The operator confirms the tenant, retrieves a fresh complete inventory
including **all** application names and projects it to the fields used
here. Keep the inventory separate from the proposed file. The operator
checks both the creating application's scope allowlist and its **Create
machine applications** permission. Set the two confirmation flags only
after those checks. Stale, incomplete or uncertain inputs stop the plan.

```json title="ops/proposed.json"
{
  "clients": [
    { "name": "Reports worker", "environment": "development",
      "scopes": ["identity:organizations:read"] }
  ]
}
```

```json title="ops/inventory.json"
{
  "complete": true,
  "canCreateMachineApplications": true,
  "creatorScopes": ["identity:applications:write", "identity:organizations:read"],
  "applications": []
}
```

```js title="ops/plan.mjs"
import { readFile } from "node:fs/promises";

function requireValid(ok) {
  if (!ok) throw new Error("Plan stopped");
}
function fields(value, names) {
  requireValid(value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === names.length && names.every(k => Object.hasOwn(value, k)));
}
function nameOf(item) {
  requireValid(typeof item.name === "string" &&
    /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,99}$/.test(item.name) && item.name === item.name.trim());
  return item.name.toLowerCase();
}

export function plan(proposed, inventory) {
  fields(proposed, ["clients"]);
  fields(inventory, ["complete", "canCreateMachineApplications", "creatorScopes", "applications"]);
  requireValid(inventory.complete === true && inventory.canCreateMachineApplications === true);
  const ceiling = inventory.creatorScopes;
  requireValid(Array.isArray(ceiling) && ceiling.includes("identity:applications:write"));
  requireValid(Array.isArray(proposed.clients) && proposed.clients.length > 0 &&
    Array.isArray(inventory.applications));
  const current = new Map(), seen = new Set();
  for (const item of inventory.applications) {
    fields(item, ["name", "environment", "grants", "scopes", "confidential", "type"]);
    const name = nameOf(item);
    requireValid(!current.has(name));
    current.set(name, item);
  }
  return proposed.clients.map((item, index) => {
    fields(item, ["name", "environment", "scopes"]);
    const name = nameOf(item);
    requireValid(!seen.has(name) && item.environment === "development");
    seen.add(name);
    requireValid(Array.isArray(item.scopes) && item.scopes.length === 1 &&
      item.scopes[0] === "identity:organizations:read" && ceiling.includes(item.scopes[0]));
    const existing = current.get(name);
    if (!existing) return { index, action: "would-create" };
    requireValid(existing.name === item.name && existing.environment === item.environment &&
      existing.confidential === true && existing.type === "first-party" &&
      Array.isArray(existing.grants) && existing.grants.length === 1 &&
      existing.grants[0] === "client_credentials" && Array.isArray(existing.scopes) &&
      existing.scopes.length === 1 && existing.scopes[0] === item.scopes[0]);
    return { index, action: "skip-and-verify" };
  });
}

if (import.meta.main) {
  try {
    requireValid(process.argv.length === 2);
    const read = async file => JSON.parse(await readFile(new URL(file, import.meta.url), "utf8"));
    const result = plan(await read("./proposed.json"), await read("./inventory.json"));
    console.log(JSON.stringify(result));
  } catch {
    console.error("Plan stopped");
    process.exitCode = 1;
  }
}
```

```sh
node ops/plan.mjs
```

Expect one `would-create` at zero-based index 0. Rehearse a matching row
and expect `skip-and-verify`. Check its immutable identity, creator,
audience and effective permissions independently. A name match alone
cannot prove ownership. A different environment, conflicting settings,
ambiguous name or unsupported field must stop the **whole** plan.
The local name policy is deliberately narrower than the API.

## Operator review

Leave the write to the operator after a separate review of the exact
effect and rollback. Each operation uses its own tenant's HTTPS origin
and a machine token for that tenant. The owner checks the credential,
permission, scope ceiling, write budget and secret destination in a
trusted environment. The file groups records. Each POST takes one record.

| Effect | Route | Authorization and impact |
| --- | --- | --- |
| Machine client | `POST /api/machine/applications` | `identity:applications:write`, Create machine applications and a creator allowlist covering the child's scopes. A 201 includes a one-time secret for direct deposit in the secret store. New clients start with no machine permissions. |
| Social provider | `POST /api/machine/identity-providers` | `identity:providers:write` and Create sign-in providers. Provider-specific configuration and secrets stay with the operator. A generic OIDC provider requires dashboard setup. |
| New account | `POST /api/machine/users` | `identity:users:write` and Create users. Account email can be sent. Require explicit approval of the recipient and message impact. Never supply passwords, verification flags or role assignments. |

Only the first row is covered by this dry run. A 409 with
`reason: already_exists` skips creation. An existing client or provider
can differ from the file. A user collision can be by email **or**
username and returns no user ID. The operator must reconcile both
identifiers before relying on the account. A 403 for the scope ceiling
means reconsider the requested access. A 429 consumes time and budget.
Respect Retry-After and check the audit record before any new decision.

For a lost response stop and reconcile. Never assume automatic rollback,
rotate a credential or delete a record as a retry. Clients outlive the
creator's permission. Retiring a test client also requires removing its
proposed entry first to avoid later recreation. Verify the exact target
and active dependencies with the owner before a separate cleanup.
