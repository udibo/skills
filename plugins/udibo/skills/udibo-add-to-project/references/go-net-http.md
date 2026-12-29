# Go net/http

**Versions** · `github.com/udibo/oauth2/go` v0.29.0, go.mod language version 1.26.0. Preserve the application's lockfile. Discuss any version change first.
Source snapshot · udibo/oauth2 tag 0.137.1, go/docs/guides, add-sign-in.md and protect-an-api.md.
Adapt the relevant excerpt to the existing routes, models and server configuration.
Replace sample origins, scope names and paths with the registered values.

## Local provider

For a test provider and app bound to fixed literal loopback addresses
over HTTP, the released sign-in guide uses `AllowLoopbackHTTP: true`
on DirectClientOptions and bff.Options and `InsecureLoopbackCookies: true`
on bff.Options. A local JWKS reader needs `AllowLoopbackHTTP: true` on
JWKSOptions when its issuer or key URL is HTTP on loopback. Keep these
settings confined to a dedicated local test configuration. Leave the
deployed client, key reader and browser cookies on HTTPS.

## Browser sign-in

Use the module root as `oauth2` and its `/bff` package. Use an absolute
trusted origin and register that origin plus `/auth/callback`. Handle each
constructor error at startup. Use a shared store for multiple instances.

```go
client, err := oauth2.NewDirectClient(oauth2.DirectClientOptions{
    Issuer: issuer, ClientID: clientID, ClientSecret: oauth2.MustSecret(clientSecret),
    Clock: time.Now,
})
if err != nil { return err }
scope, err := oauth2.NewScope("openid", "profile")
if err != nil { return err }
sessions, err := bff.NewMemorySessionStore(time.Now, time.Hour)
if err != nil { return err }
browser, err := bff.New(bff.Options{
    Client: client, Origin: origin, Clock: time.Now, Sessions: sessions, Scope: scope,
})
if err != nil { return err }
mux.Handle("/auth/", browser)
```

Preserve the prefix. Pass the browser cookie and same-origin X-CSRF header to
session requests. For a cookie route use `browser.Protect` with a resource
reader and handler.

## Protected API

Build `oauth2.NewJWKSTokenReader` with `oauth2.JWKSOptions` containing
`Issuer`, `Audience`, a fixed `Algorithms` allowlist and `Lookup` mapping
verified client and user IDs to the app's models. Mount a separate handler for
direct bearer requests. Register the client and user lookup functions with
the signatures below. Resolve IDs against the app's known clients and users.
A missing or deleted record returns (nil, nil). The models implement
`ClientID() string` and `UserID() string`, respectively. Service tokens can
have no user. Preserve the existing response and the public health route.

```go
// lookupClient and lookupUser use the application's current records.
lookup := oauth2.ModelLookup{
    Client: func(ctx context.Context, id string) (oauth2.Client, error) {
        return lookupClient(ctx, id)
    },
    User: func(ctx context.Context, id string) (oauth2.User, error) {
        return lookupUser(ctx, id)
    },
}
reader, err := oauth2.NewJWKSTokenReader(oauth2.JWKSOptions{
    Issuer: issuer, Audience: audience, JWKSURL: keyURL,
    Algorithms: []string{"ES256"}, Lookup: lookup, Clock: time.Now,
})
if err != nil { return err }
```

Set the verifier's algorithm from trusted issuer configuration. The
resource origin is the trusted public scheme and host with any port.
The audience can include a path.

```go
required, err := oauth2.NewScope("reports:read")
if err != nil { return err }
reports, err := oauth2.NewResourceHandler(oauth2.ResourceServerOptions{
    Services: &oauth2.ResourceContext{Origin: origin, Tokens: reader},
    Clock: time.Now, Scope: oauth2.ScopeRequirement{Required: required},
}, handler)
if err != nil { return err }
mux.Handle("GET /reports", reports)
```

Read `oauth2.RequestToken(r.Context())` in the guarded handler. Require a user for personal data.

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
