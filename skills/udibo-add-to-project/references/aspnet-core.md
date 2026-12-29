# ASP.NET Core

**Versions** · `Udibo.OAuth2` and `Udibo.OAuth2.AspNetCore` 0.7.0, .NET SDK 10.0.405. Preserve the application's lockfile. Discuss any version change first.
Source snapshot · udibo/oauth2 tag 0.137.1, csharp/docs/guides, add-sign-in.md and protect-an-api.md.
Adapt the relevant excerpt to the existing routes, models and server configuration.
Replace sample origins, scope names and paths with the registered values.

## Local provider

For the isolated local example in the released sign-in guide, first
verify that the configured origin and issuer are fixed literal loopback
addresses with the expected ports. Use a dedicated HTTP client restricted
to the trusted test issuer for the lifetime of the app. Keep it out of
the deployed configuration. For that local HTTP BFF only, the guide sets
`AllowInsecureEndpoints = true`, `Cookie = new() { Secure = false }` and
`TrustedHttpClient = http`. For local API key discovery set the reader's
`TrustedHttpClient` to that client and `Jwks` to the registered key URL.
Use a Uri for the issuer and a Secret for a confidential client.

```csharp
using var http = new HttpClient(new SocketsHttpHandler {
    UseCookies = false, AllowAutoRedirect = false, UseProxy = false
});
```

## Browser sign-in

Use the Udibo.OAuth2 and Udibo.OAuth2.AspNetCore namespaces. Set the HTTPS
origin and issuer from trusted configuration and register the exact callback.
Use a Secret value from configuration as `configuredSecret`. Build the backend once. Register it before Build and map it afterwards.

```csharp
var backend = new Bff(new() {
    Origin = new(origin), Issuer = issuer, ClientId = clientId, ClientSecret = configuredSecret, Scope = Scope.Parse("openid profile"),
    Sessions = new MemorySessionStore(), Pending = new MemoryAuthRequestStorage(shared: true)
});
builder.Services.AddUdiboOAuth2Bff(backend);
var app = builder.Build();
app.MapUdiboOAuth2Bff();
```

Use the memory stores only locally. Keep the existing cookie scheme for
interactive sign-in. A bearer scheme cannot create a browser session.

## Protected API

Create a `JwksTokenReader<Caller, Person>` with trusted `Issuer`, `Audience`
and `Jwks`. Map verified claims using `GetClientAsync` and `GetUserAsync`.
Register the scheme and policy before Build. Preserve the browser default
scheme in a mixed app by using the parameterless overload.
`RequireScope` selects the resource scheme for this policy.

```csharp
builder.Services.AddAuthentication()
    .AddUdiboOAuth2ResourceServer(new ResourceServer<Caller, Person>(reader));
builder.Services.AddAuthorizationBuilder().AddPolicy("read", p =>
    p.RequireScope(Scope.Parse("posts:read")));
```

```csharp
app.UseAuthentication();
app.UseAuthorization();
app.MapGet("/posts", () => "First post").RequireAuthorization("read");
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
