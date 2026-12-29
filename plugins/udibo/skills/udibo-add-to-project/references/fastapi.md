# FastAPI

**Versions** · `udibo-oauth2[fastapi]` 0.11.1, FastAPI 0.165.1. Preserve the application's lockfile. Discuss any version change first.
Source snapshot · udibo/oauth2 tag 0.137.1, python/docs/guides, add-sign-in.md and protect-an-api.md, with fastapi.md.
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

Keep the existing FastAPI app as `site`. Serve its BFF wrapper and close the
client in the application's lifespan. Supply the resource server below when
proxying same-origin cookie requests to protected handlers.

```python
import os

from fastapi import FastAPI

from udibo.oauth2.client import DirectClient
from udibo.oauth2.bff import (
    Bff,
    EncryptedCookieAuthRequestStorage,
    EncryptedCookieSessionStore,
)

client_id = os.environ["OAUTH_CLIENT_ID"]
cookie_material = os.environ["COOKIE_SECRET"]
client = DirectClient(
    issuer=os.environ["OAUTH_ISSUER"],
    client_id=client_id, client_secret=os.environ["OAUTH_CLIENT_SECRET"],
    redirect_uri="https://app.example.com/auth/callback",
    scope="openid profile notes:read",
)
bff = Bff(
    client=client,
    session_store=EncryptedCookieSessionStore(secret=cookie_material, key_context=client_id),
    auth_request_storage=EncryptedCookieAuthRequestStorage(secret=cookie_material, key_context=client_id),
    resource_server=resource_server,
)

site = FastAPI()
app = bff.asgi(site)
```

Use a private cookie key of at least 32 random bytes. Keep the callback at the registered app origin.

## Protected API

Register the error handler on the app that owns the bearer endpoint. For a
separate bearer API use `protect` directly. A cookie-facing sub-app can instead
use `site.mount("/api", bff.protect(api))` with the same resource guard inside.

```python
from typing import Annotated

from fastapi import Depends, FastAPI

from udibo.oauth2 import Client, User
from udibo.oauth2.fastapi import install_error_handler, protect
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

app = FastAPI()
install_error_handler(app)
Profile = Annotated[
    AuthenticatedContext[Client, User], Depends(protect(resource_server, "profile"))
]

@app.get("/api/me")
async def me(auth: Profile) -> dict[str, str | None]:
    return {
        "client": auth.client.id,
        "user": auth.user.id if auth.user else None,
        "scope": str(auth.scope) if auth.scope else None,
    }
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
