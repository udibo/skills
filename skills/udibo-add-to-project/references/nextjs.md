# Next.js

**Versions** · `@udibo/oauth2` 0.137.1, Next.js 16.5.3, React and React DOM 19.3.1, Hono 4.13.28. Preserve the application's lockfile. Discuss any version change first.
Source snapshot · udibo/oauth2 tag 0.137.1, typescript/docs/guides, add-sign-in.md and protect-an-api.md, with nextjs.md.
Adapt the relevant excerpt to the existing routes, models and server configuration.
Replace sample origins, scope names and paths with the registered values.

## Local provider

For a disposable test app bind only to literal loopback. Configure the
exact app origin, issuer and callback with their ports. Use a separate
test cookie name and `cookie: { secure: false }` only on that isolated
HTTP loopback listener. Keep HttpOnly and CSRF checks. Use HTTPS and
secure cookies everywhere else. Share the BFF instance across handlers
so the callback can resolve the pending request. Keep bearer endpoints
independent of the signed-in cookie.

## Browser sign-in

`DirectClient` 0.137.1 uses S256 PKCE and state in the authorization code
flow. It neither sends nor verifies an OIDC nonce. If the existing flow
checks a nonce or the issuer requires one, keep the nonce-aware handler.
Stop and agree on a compatible integration before replacing it.

Use `app/auth/[...path]/route.js` for the callback at `/auth/callback`.
A route under `app/api/auth` has a different public prefix. Keep the full
path and query. Build a server-only HonoBff with a fixed DirectClient and
shared stores, then delegate both verbs. Keep keys out of NEXT_PUBLIC values.

```js
import { Hono } from "hono";
import { DirectClient } from "@udibo/oauth2/client";
import {
  EncryptedCookieAuthRequestStorage,
  EncryptedCookieSessionStore,
  HonoBff,
} from "@udibo/oauth2/hono/bff";
const bff = new HonoBff({
  client: new DirectClient({ issuer, clientId, clientSecret, redirectUri }),
  scope: "openid profile",
  sessionStore: new EncryptedCookieSessionStore(keys),
  authRequestStorage: new EncryptedCookieAuthRequestStorage(keys),
});
const app = new Hono().route("/auth", bff.routes());

export const runtime = "nodejs";
/** @param {Request} request */
export function GET(request) {
  return app.fetch(request);
}
export const POST = GET;
```

Supply `keys` with a stable high-entropy `secret` and application-specific
`keyContext`. Keep the browser on the same origin. Disable shared caching
for session data and never pass tokens to a client component.

## Protected API

Use `JwksTokenReader` from `@udibo/oauth2/server/resource` with a fixed issuer
and API audience. Map verified claims to known application models. Keep a
service client distinct from a signed-in user. Install the guard on the API
route before reading any data.

```ts
import { JwksTokenReader } from "@udibo/oauth2/server/resource";
import { HonoResourceServer } from "@udibo/oauth2/hono/resource-server";

const tokenService = new JwksTokenReader({
  issuer: settings.issuer, audience: settings.apiAudience,
  getClient: (claims) => ({ id: String(claims.client_id) }),
  getUser: (claims) => claims.sub && claims.sub !== claims.client_id
    ? { id: claims.sub } : undefined,
});
const api = new HonoResourceServer({ services: { tokenService } });
app.get("/orders", api.protect("orders:read"), (c) => {
  const { client } = api.getContext(c);
  return c.json({ client: client.id });
});
```

For an App Router handler export the API app's fetch wrapper on the matching
verb and keep the entire public route in Hono. For a separate API the BFF can
forward to a fixed upstream. Verify the token again on that API.

## Check the boundary

Start with a fresh browser and an invented user on a local issuer. Follow login
and the exact registered callback, reload the protected page and sign out.
Confirm the next request cannot read it. Keep state, S256 PKCE and CSRF
checks enabled. Preserve any nonce validation. Use shared durable stores in production. Keep tokens and all
private settings on the server.

For the API, use an access token intended for this resource. Check 401 with a
Bearer challenge for a missing, invalid, expired or wrong-audience token, 403
for insufficient scope and success for a permitted request. Check record
ownership and tenant membership separately. A valid session alone grants no
access to a bearer-only route.
