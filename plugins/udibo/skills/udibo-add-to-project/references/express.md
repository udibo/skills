# Express

**Versions** · `@udibo/oauth2` 0.137.1, Express 5.3.0. Preserve the application's lockfile. Discuss any version change first.
Source snapshot · udibo/oauth2 tag 0.137.1, typescript/docs/guides, add-sign-in.md and protect-an-api.md, with express.md.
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

Mount the BFF once. Register `/auth/callback`. Keep any separate upstream
proxy before body parsers. Use these memory stores only for a local run.

```typescript
import express from "express";
import { DirectClient } from "@udibo/oauth2/client";
import {
  ExpressBff,
  MemoryAuthRequestStorageFactory,
  MemorySessionStore,
} from "@udibo/oauth2/express/bff";

const app = express();
const bff = new ExpressBff({
  client: new DirectClient({
    issuer: process.env.AUTH_ISSUER!,
    clientId: process.env.AUTH_CLIENT_ID!,
    clientSecret: process.env.AUTH_CLIENT_SECRET!,
    redirectUri: "https://app.example.com/auth/callback",
  }),
  scope: "openid profile",
  sessionStore: new MemorySessionStore(),
  authRequestStorage: new MemoryAuthRequestStorageFactory(),
});

app.use("/auth", bff.routes());
app.get("/", bff.readSession(), (_req, res) => {
  res.send(bff.getSession(res).isAuthenticated
    ? '<a href="/account">Account</a>'
    : '<a href="/auth/login?return_to=/account">Sign in</a>');
});
app.get("/account", bff.requireSession(), (_req, res) => {
  res.json({ user: bff.getSession(res).user });
});
```

## Protected API

For an API accepting bearer tokens directly, mount this separately from the
cookie BFF and its proxy. Preserve the existing route and response.

```ts
import { JwksTokenReader } from "@udibo/oauth2/server/resource";
import { ExpressResourceServer } from "@udibo/oauth2/express/resource-server";
const tokenService = new JwksTokenReader({
  issuer, audience, getClient: (claims) => ({ id: String(claims.client_id) }),
});
const api = new ExpressResourceServer({ services: { tokenService } });
app.get("/orders", api.protect("orders:read"), (_req, res) => {
  res.json({ client: api.getContext(res).client.id });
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
