# Hono

**Versions** · `@udibo/oauth2` 0.137.1, Hono 4.13.17 (pilot) or 4.13.28 (guide). Preserve the application's lockfile. Discuss any version change first.
Source snapshot · udibo/oauth2 tag 0.137.1, typescript/docs/guides, add-sign-in.md and protect-an-api.md, with use-udibo.md.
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

Create the client once. Omit `resolveOrigin` for a fixed issuer. Use a free
prefix and register its callback including that prefix. This pilot keeps the
original login and support cookies. Use a separate hostname if another flow
owns the same transient state cookie. Serve production callbacks over HTTPS.

```ts title="server/sign-in.ts"
import { DirectClient } from "@udibo/oauth2/client";
import { HonoBff, type HonoBffOptions } from "@udibo/oauth2/hono/bff";

type SignInSettings = {
  issuer: string;
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
};

export function createSignIn(
  settings: SignInSettings,
  stores: Pick<HonoBffOptions, "sessionStore" | "authRequestStorage">,
): HonoBff {
  const callback = new URL(settings.callbackUrl);
  return new HonoBff({
    ...stores,
    client: new DirectClient({
      issuer: settings.issuer,
      clientId: settings.clientId,
      clientSecret: settings.clientSecret,
      redirectUri: callback.href,
    }),
    scope: "openid profile",
    paths: {
      basePath: "/pilot-auth",
      login: "/pilot-auth/login",
      callback: callback.pathname,
      session: "/pilot-auth/session",
      logout: "/pilot-auth/logout",
    },
    cookie: { name: "pilot_session", secure: callback.protocol === "https:" },
  });
}
```

Mount `app.route("/pilot-auth", bff.routes())` before catch-all routes. Use
`await bff.readSession(c)` inside a protected handler and check
`isAuthenticated` and the mapped user before reading data. Use
`MemorySessionStore` and `MemoryAuthRequestStorageFactory` from the same
BFF module only in a disposable single-process app.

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
