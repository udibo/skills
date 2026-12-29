# Check the sign-in environment

Use this narrow deployment check for a **confidential web backend** with
one production callback. Keep native, public, service and development
registrations separate. Ask the operator to compare the approved issuer,
application ID, callback, grants and scopes with the deployed configuration
and registration. Use the UUID of the application, not its display name.
Never load a secret file to check whether a setting exists.

This example compares an independently reviewed profile to a projection of
public deployment fields. Keep the trusted values in the reviewed check,
outside the incoming data. Take `id`, `redirectUris`, `grants`, `environment`
and `confidential` from the selected registration. Take `clientId`, `callback`,
`issuer` and `requestedScopes` from the deployed app. These interactive
OIDC scopes belong in the login request. The registration's `scopes`
allowlist for machine tokens is separate. The credential store provides
only a presence flag. The example runs offline.

```json title="ops/deploy.json"
{
  "issuer": "https://identity.example",
  "clientId": "7b410da2-7ee4-4092-88b3-05a5c6dfcc21",
  "id": "7b410da2-7ee4-4092-88b3-05a5c6dfcc21",
  "environment": "production",
  "confidential": true,
  "callback": "https://reports.example/auth/callback",
  "redirectUris": ["https://reports.example/auth/callback"],
  "grants": ["authorization_code"],
  "requestedScopes": ["openid", "profile"],
  "credentialPresent": true
}
```

```js title="ops/check.mjs"
import { readFile } from "node:fs/promises";

const expected = {
  issuer: "https://identity.example",
  clientId: "7b410da2-7ee4-4092-88b3-05a5c6dfcc21",
  id: "7b410da2-7ee4-4092-88b3-05a5c6dfcc21",
  environment: "production", confidential: true,
  callback: "https://reports.example/auth/callback",
  redirectUris: ["https://reports.example/auth/callback"],
  grants: ["authorization_code"], requestedScopes: ["openid", "profile"],
  credentialPresent: true
};

export function differences(actual) {
  if (!actual || typeof actual !== "object" || Array.isArray(actual) ||
      Object.keys(actual).some(k => !Object.hasOwn(expected, k))) return ["shape"];
  return Object.keys(expected).filter(k => {
    const value = actual[k], wanted = expected[k];
    if (!Array.isArray(wanted)) return value !== wanted;
    return !Array.isArray(value) || value.length !== wanted.length ||
      !wanted.every(item => value.includes(item));
  });
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 2) throw new Error();
    const file = await readFile(new URL("./deploy.json", import.meta.url), "utf8");
    const issues = differences(JSON.parse(file));
    if (issues.length) {
      console.error("Review " + issues.join(", "));
      process.exitCode = 1;
    } else console.log("Public settings match");
  } catch {
    console.error("Check the input");
    process.exitCode = 1;
  }
}
```

```sh
node ops/check.mjs
```

Expect `Public settings match`. Change just the callback's final slash and
expect exit 1 naming the field. Restore the input. Never add a wildcard or broaden a grant
to make the comparison pass.

A match verifies only these supplied fields. Before release, the operator
checks the secret binding and expiry on every replica without displaying
values. Verify the real flow in an approved test environment, including an
unexpected callback, denied API access and logout. If a rotation fails,
pause deployment. The operator may restore the prior binding only while it
remains valid and uncompromised. Never re-enable a revoked credential.
