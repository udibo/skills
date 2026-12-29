# React Router

**Versions** · `@udibo/oauth2` 0.137.1, React Router 8.4.0 and Hono 4.13.17 (pilot). Preserve the application's lockfile. Discuss any version change first.
Source snapshot · udibo/oauth2 tag 0.137.1, typescript/docs/guides, add-sign-in.md and protect-an-api.md, with react.md and use-udibo.md.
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

On the Hono host, before the React Router request handler, mount the BFF.
Use the project's exact public callback. The in-memory stores below are for
one local process only.

```ts
import { DirectClient } from "@udibo/oauth2/client";
import { HonoBff, MemorySessionStore, MemoryAuthRequestStorageFactory } from "@udibo/oauth2/hono/bff";
const bff = new HonoBff({
  client: new DirectClient({ issuer, clientId, clientSecret, redirectUri }),
  scope: "openid profile",
  sessionStore: new MemorySessionStore(),
  authRequestStorage: new MemoryAuthRequestStorageFactory(),
});
app.route("/auth", bff.routes());
```

Use `/auth/login?return_to=/account` and register `/auth/callback` under
the app origin. In the Hono request handler use `await bff.readSession(c)`.
Pass only a minimal user projection through the existing server load context.
Authorize in the loader before data access. Use a private, no-store response
and omit tokens from all loader and hydration data. If there is no Hono host,
agree the server adapter before changing the architecture.

### Sign-out controls on a server-rendered page

Keep the current route and its loader. Render the verified subject as text.
Show a sign-in link for guests and a sign-out button for the signed-in user.
A static router without hydration needs a client script to bind the button.
Use the existing same-origin bundle or an allowed external script. Keep
the CSP in place and never interpolate user data into script text.

Send a same-origin POST to `/auth/logout` with the configured CSRF header
and value. Preserve the server's origin check. If manually handling a 303,
follow only a fixed local path back to the signed-out page. Re-read session
state from the server. Do not treat an opaque redirect, a stale loader or
a network failure as proof of logout. Keep the UI retryable on failure.
The bundled `udibo-test-sign-in` guide covers manual redirects and checks
the protected route after reload.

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

Mount API routes before the router fallback so missing credentials return a challenge instead of HTML.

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
