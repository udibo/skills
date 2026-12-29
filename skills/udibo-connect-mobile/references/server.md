# App server for native sign-in

Pair this Node.js 26 example with the [mobile session](session.md).
These four paths belong to the developer's own API. They are not
provider routes. A client with a backend can split one public-client
transaction across the app and its trusted server. There is no client
secret. The authorization code returns to the installed app. Only the
backend exchanges it. OAuth tokens never come back to the device.

## Bind the endpoints

Check the tenant's OpenID configuration against a trusted issuer.
Require exact issuer equality, authorization response `iss`, ES256
signing for this registration, S256 and the approved HTTPS authorization,
token and JWKS endpoints. Pin all four URLs in configuration before
use. Keep all token and key requests on trusted origins without redirects.
These values must never come from a request, deep link, or token header.
Change the example's app ID, callback and endpoint literals together.
Do not deploy the example hosts.

Mount the four operations behind a rate-limited, no-store JSON POST
boundary. Reject cookies as authority, unexpected content types, browser
cross-origin access, duplicate fields and oversize inputs. Do not use
query parameters for the proof or app session. Redact bodies, URLs and
exceptions at the edge and in tracing. Map errors to a generic refusal.
Protect the server routes with request and upstream deadlines.

```js title="server/mobile.mjs"
import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, customFetch, jwtVerify } from "jose";

const issuer = "https://login.example";
const clientId = "reports";
const redirect = "com.example.reports://callback";
const authorize = issuer + "/api/oauth2/authorize";
const token = issuer + "/api/oauth2/token";
const keys = createRemoteJWKSet(new URL(issuer + "/api/oauth2/jwks"), {
  [customFetch]: (url, options) => fetch(url, { ...options, redirect: "error" }),
});
const fresh = () => randomBytes(32).toString("base64url");
const digest = value => createHash("sha256").update(value).digest("base64url");
function requireValid(condition) {
  if (!condition) throw new Error("Refused");
}

export function mobileApi({ attempts, sessions }) {
  async function start() {
    const proof = fresh(), state = fresh(), nonce = fresh(), verifier = fresh();
    await attempts.put(digest(proof), { state, nonce, verifier }, 120);
    const query = new URLSearchParams({
      client_id: clientId, response_type: "code", scope: "openid",
      redirect_uri: redirect, state, nonce, code_challenge: digest(verifier),
      code_challenge_method: "S256",
    });
    return { proof, url: authorize + "?" + query };
  }

  async function finish({ proof, link }) {
    requireValid(typeof proof === "string" && /^[\w-]{43}$/.test(proof));
    const saved = await attempts.take(digest(proof));
    requireValid(saved && typeof link === "string" && link.length <= 8192);
    requireValid(link.startsWith(redirect + "?") && !/[#\s\\]/.test(link));
    const params = new URLSearchParams(link.slice(redirect.length + 1));
    for (const key of params.keys()) {
      requireValid(["code", "state", "iss", "session_state"].includes(key));
      requireValid(params.getAll(key).length === 1);
    }
    const code = params.get("code");
    requireValid(code && !/[\s\x00-\x1f\x7f]/.test(code));
    requireValid(params.get("state") === saved.state && params.get("iss") === issuer);
    const response = await fetch(token, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
      body: new URLSearchParams({
        client_id: clientId, grant_type: "authorization_code", code,
        redirect_uri: redirect, code_verifier: saved.verifier,
      }),
    });
    requireValid(response.status === 200 &&
      /^application\/json(?:;|$)/i.test(response.headers.get("content-type") ?? ""));
    const data = await response.json();
    requireValid(!("error" in data) && typeof data.id_token === "string");
    const { payload } = await jwtVerify(data.id_token, keys, {
      algorithms: ["ES256"], issuer, audience: clientId,
      requiredClaims: ["sub", "exp", "iat", "nonce"], maxTokenAge: 180,
    });
    requireValid(payload.aud === clientId && payload.nonce === saved.nonce);
    requireValid(payload.azp === undefined || payload.azp === clientId);
    requireValid(typeof payload.sub === "string" && payload.sub.length > 0);
    const session = fresh();
    await sessions.put(digest(session), { issuer, subject: payload.sub }, 600);
    return { session };
  }

  async function me({ session }) {
    requireValid(typeof session === "string" && /^[\w-]{43}$/.test(session));
    const user = await sessions.get(digest(session));
    requireValid(user);
    return user;
  }

  async function logout({ session }) {
    requireValid(typeof session === "string" && /^[\w-]{43}$/.test(session));
    await sessions.take(digest(session));
    return { signedOut: true };
  }
  return { start, finish, me, logout };
}
```

## Storage contract

Use `jose` 6.2.12 on the server. Supply two private, separate, bounded
stores shared by the API replicas. `put(key, value, seconds)` must insert
only a fresh key with a mandatory TTL. `get` returns only a live value.
`take` must atomically read and delete a live value, returning nothing
on a miss. Fail closed on storage errors. Scope both stores to this
registration and environment. Invalidate attempts on configuration
changes. Expire unused and interrupted attempts, including those lost
when a user closes the browser.

This sample accepts a single ID-token audience. It uses the subject only
after validation. Keep API authorization separate. Enforce active
membership, tenant, action and object checks at each operation. Invalidate
sessions on account disablement. Never use an ID token as an API bearer.
No refresh or offline grant is needed here. Map /me after logout to 401,
permission denial to 403 and service failure to 503. Revoke the server
session before acknowledging logout. A logout of the issuer or other
devices requires separate policy and verification.
