# Rails

**Versions** · `udibo-oauth2` 0.10.1, Action Pack 8.1.4.1, Rack 3.2.9. Preserve the application's lockfile. Discuss any version change first.
Source snapshot · udibo/oauth2 tag 0.137.1, ruby/docs/guides, run-a-local-identity-provider.md, add-sign-in.md and protect-an-api.md, with rails.md.
Adapt the relevant excerpt to the existing routes, models and server configuration.
Replace sample origins, scope names and paths with the registered values.

## Local provider

For a local browser test, pin the app and issuer to literal loopback
addresses and known ports. In that isolated HTTP configuration only, the
released Rails guide passes `secure: false, allow_insecure_endpoints: true`
to Bff and `transport: Udibo::OAuth2::NetHttpTransport.new(allow_private_network: true)`.
The transport option belongs to the transport. Use HTTPS and secure cookies
in deployment. The token reader for a separate API requires HTTPS for
the issuer and key URL, even for development. Keep that requirement and
use a local HTTPS test issuer or an existing trusted verifier that supports
the intended local configuration.

## Browser sign-in

Create one server-side BFF at boot. For a confidential client supply
`client_secret` through `Udibo::OAuth2::Secret`. Mount the Rack handler
in the existing routes. Keep its public origin fixed behind a proxy.

```ruby
require "json"
require "udibo/oauth2"

origin = "https://app.example"
bff = Udibo::OAuth2::Bff.new(
  origin: origin, issuer: "https://issuer.example",
  client_id: "notes", scope: "openid profile",
  api_upstream: "https://api.example"
)
```

```ruby
oauth = Udibo::OAuth2
handle = lambda { |request_env|
  oauth::Rack.response(bff.call(oauth::Rack.request(request_env, origin: origin)))
}
Rails.application.routes.draw do
  match "/auth/*path", via: [:get, :post], to: handle
end
```

Use the same configured origin in both places. Register /auth/callback.
Use POST for logout with the same-origin CSRF header.

## Protected API

The built-in reader below requires HTTPS. For a service using an existing
trusted verifier with a different transport, the public adapter contract is
`reader.get_token(raw)`. Register it as `ResourceServer.new(token_reader: reader)`.
Return nil on failure. Only after validating the complete JWT access token
may the adapter return a `Udibo::OAuth2::Token` with a mapped client, the
raw value wrapped in Secret, the verified expiration as a UTC Time and
the verified scope parsed with `Udibo::OAuth2::Scope.parse`. Keep user nil
for a machine identity. Preserve sender binding. Reject bound tokens if
the verifier cannot check their binding. Never stub a successful reader.

Pin the trusted issuer, JWKS location and allowed algorithms in configuration.
Verify the signature, JWT media type, issuer, audience, lifetime and required
claims. Reject malformed or ambiguous input. Ignore untrusted URLs.
Use the app's existing verifier or a maintained library. When no compatible
verifier is available, stop. The application needs a local HTTPS issuer.

Initialize the reader once with the issuer's allowed algorithms and trusted
API audience. Require a person before returning personal data.

```ruby
require "udibo/oauth2"

model = Data.define(:id)
jwt = Udibo::OAuth2::JwksTokenReader.new(
  issuer: "https://issuer.example", audience: "https://api.example",
  algorithms: ["RS256", "ES256"],
  get_client: ->(claims) { model.new(claims.fetch("client_id")) },
  get_user: ->(claims) {
    subject = claims["sub"]
    next nil if subject.nil? || subject.empty? || subject == claims["client_id"]
    model.new(subject)
  }
)
api = Udibo::OAuth2::ResourceServer.new(token_reader: jwt)
```

In the API controller load `udibo/oauth2/rails`, include
`Udibo::OAuth2::Rails::Controller` and apply
`require_oauth2 api, origin: "https://api.example", scope: "notes:read", only: :index`
with the configured server available at class definition. Read
`oauth_token.client.id` only after the guard. Deny access to personal data unless
`oauth_token.user` maps to the intended person in the current tenant.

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
