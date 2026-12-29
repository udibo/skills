# Django

**Versions** · `udibo-oauth2[django]` 0.11.1, Django 5.2.20 or 6.1.4 according to the locked Python version. Preserve the application's lockfile. Discuss any version change first.
Source snapshot · udibo/oauth2 tag 0.137.1, python/docs/guides, add-sign-in.md and protect-an-api.md, with django.md and django-rest-framework.md.
Adapt the relevant excerpt to the existing routes, models and server configuration.
Replace sample origins, scope names and paths with the registered values.

## Local provider

For isolated tests on a fixed loopback HTTP issuer, DirectClient accepts
the loopback origin. Use `BffCookieOptions(secure=False)` only for the
test app bound to literal loopback over HTTP. Keep HttpOnly and the
same-origin CSRF header. For the API, the default key reader transport
refuses private addresses. For this local issuer only, provide
`transport=AiohttpTransport(allow_private_network=True)` from
`udibo.oauth2.transport` to JwksTokenReader and close the transport at
shutdown. Use a trusted fixed issuer and local key endpoint. Never take
either from a request or an unverified token. Use HTTPS in deployment.

## Browser sign-in

Register the BFF once in the existing URL configuration ahead of a catch-all.
Use the issuer and callback from settings. The pending sign-in and session
stores below are disposable. Keep the client open for the app lifetime.

```python
from udibo.oauth2.bff import Bff, MemoryAuthRequestStorageFactory, MemorySessionStore
from udibo.oauth2.client import DirectClient
from udibo.oauth2.django import bff_urls
client = DirectClient(issuer=issuer, client_id=client_id, client_secret=client_secret,
                      redirect_uri=callback)
bff = Bff(client=client, auth_request_storage=MemoryAuthRequestStorageFactory(),
          session_store=MemorySessionStore(), scope="openid")
urlpatterns.extend(bff_urls(bff))
```

Keep the public path `/auth/callback` exact. A trailing slash redirect can
lose the response. A 200 on `/auth/session` may describe a signed-out browser.
Check `isAuthenticated` and keep Django's own CSRF middleware.

## Protected API

Wrap the actual Django view, including a REST Framework view after
`as_view()`. Build the reader once. Keep existing object permissions.

```python
from udibo.oauth2 import Client, User
from udibo.oauth2.server import (
    AuthenticatedContext,
    JwksTokenReader,
    JwtAccessTokenClaims,
    ResourceServer,
    ResourceServerServices,
)

def client_of(claims: JwtAccessTokenClaims) -> Client:
    return Client(id=str(claims.get("client_id")))

def user_of(claims: JwtAccessTokenClaims) -> User | None:
    # A client-credentials token names the client as its subject.
    subject = claims.get("sub")
    return None if not subject or subject == claims.get("client_id") else User(id=str(subject))

reader = JwksTokenReader(
    issuer="https://auth.example.com",
    audience="https://api.example.com",
    get_client=client_of,
    get_user=user_of,
)
resource_server = ResourceServer(
    services=ResourceServerServices(token_service=reader), realm="Example API"
)
```

```python
from udibo.oauth2.django import protect
reports = protect(resource_server, "reports:read")(Reports.as_view())
urlpatterns.append(path("reports/", reports))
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
