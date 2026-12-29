# axum

**Versions** · `udibo-oauth2` and `udibo-oauth2-axum` =0.12.1 with bff, resource and reqwest features, axum =0.8.9. Preserve the application's lockfile. Discuss any version change first.
Source snapshot · udibo/oauth2 tag 0.137.1, rust/docs/guides, run-a-local-identity-provider.md, add-sign-in.md and protect-an-api.md.
Adapt the relevant excerpt to the existing routes, models and server configuration.
Replace sample origins, scope names and paths with the registered values.

## Local provider

For a test provider on a fixed literal loopback origin, construct
`ReqwestHttpClient::builder().allow_private_network(true).build()?`
in the local test configuration only. Use that transport in place of
`ReqwestHttpClient::new()?` for the client or JWKS reader below. Wrap it
in `Arc::new` for DirectClient. The default transport refuses loopback.
The client already accepts HTTP on loopback. Keep the ordinary endpoint
checks. Never use the test transport with request-supplied endpoints.
Preserve existing routes outside the auth mount.

## Browser sign-in

Mount BffRoutes on the existing router. Use a shared pending-request key
with a separate session store. The memory store is for local use.

```rust
use std::sync::Arc;

use axum::Router;
use udibo_oauth2::bff::{Bff, EncryptedCookieAuthRequestStorage, MemorySessionStore};
use udibo_oauth2::client::{DirectClient, DirectClientOptions};
use udibo_oauth2::transport::ReqwestHttpClient;
use udibo_oauth2_axum::bff::{BffRoutes, tokio_spawn};

fn required(name: &str) -> Result<String, String> {
    std::env::var(name).map_err(|_| format!("missing {name}"))
}

fn bff() -> Result<BffRoutes, Box<dyn std::error::Error>> {
    let client = DirectClient::new(
        DirectClientOptions::new(required("AUTH_CLIENT_ID")?, Arc::new(ReqwestHttpClient::new()?))
            .with_issuer(required("AUTH_ISSUER")?)
            .with_client_secret(required("AUTH_CLIENT_SECRET")?)
            .with_redirect_uri(required("AUTH_CALLBACK_URL")?),
    )?;
    let pending = EncryptedCookieAuthRequestStorage::builder(required("AUTH_REQUEST_SECRET")?)
        .build()?;
    let bff = Bff::builder(Arc::new(client), Arc::new(MemorySessionStore::new()), Arc::new(pending))
        .spawn(tokio_spawn())
        .scope("openid profile read")
        .default_return_to("/")
        .build()?;
    Ok(BffRoutes::new(bff))
}
```

Call `routes.mount(router)` once with the constructed BffRoutes. Preserve the callback prefix.

## Protected API

Use a JwtAccessTokenMapper for verified client and user models. Layer
Protect only on the bearer router before merging it with public and browser
routes. Use the configured HTTPS issuer and API identifier.

```rust
use std::borrow::Cow;
use udibo_oauth2::OAuth2Types;
use udibo_oauth2::models::{Client, User};
#[derive(Clone, Debug)] pub struct ApiClient { pub id: String }
impl Client for ApiClient { fn id(&self) -> &str { &self.id } }
#[derive(Clone, Debug)] pub struct ApiUser { pub id: String }
impl User for ApiUser { fn id(&self) -> Cow<'_, str> { Cow::Borrowed(&self.id) } }
#[derive(Clone, Debug)] pub struct Api;
impl OAuth2Types for Api { type Client = ApiClient; type User = ApiUser; }
use std::sync::Arc;

use axum::routing::get;
use axum::{Json, Router};
use serde_json::{Value, json};
use udibo_oauth2::error::ServiceError;
use udibo_oauth2::resource::{
    JwksTokenReader, JwtAccessTokenClaims, JwtAccessTokenMapper, ResourceServer,
};
use udibo_oauth2::services::{ResourceContext, StaticResolver, TokenReader, async_trait};
use udibo_oauth2::transport::ReqwestHttpClient;
use udibo_oauth2_axum::resource::{Protect, Protected};

struct Claims;

#[async_trait]
impl JwtAccessTokenMapper<Api> for Claims {
    async fn client(&self, claims: &JwtAccessTokenClaims) -> Result<ApiClient, ServiceError> {
        Ok(ApiClient { id: claims.client_id.clone() })
    }

    async fn user(&self, claims: &JwtAccessTokenClaims) -> Result<Option<ApiUser>, ServiceError> {
        // A client-credentials token names the client as its subject.
        Ok((claims.sub != claims.client_id).then(|| ApiUser { id: claims.sub.clone() }))
    }
}

struct Tokens(Arc<dyn TokenReader<Api>>);

impl ResourceContext<Api> for Tokens {
    type TokenReader = dyn TokenReader<Api>;

    fn token_reader(&self) -> &Self::TokenReader {
        &*self.0
    }
}

async fn me(Protected(token): Protected<Api>) -> Json<Value> {
    Json(json!({
        "client": token.client().id,
        "user": token.user().map(|user| user.id.clone()),
        "scope": token.scope().map(ToString::to_string),
    }))
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let reader = JwksTokenReader::new(
        "https://auth.example.com",
        ["https://api.example.com"],
        Claims,
        ReqwestHttpClient::new()?,
    )?;
    let server = Arc::new(
        ResourceServer::new(StaticResolver::new(Tokens(Arc::new(reader))))
            .with_realm("Example API")?,
    );
    let app = Router::new()
        .route("/api/me", get(me))
        .layer(Protect::new(server).with_scope("profile".parse()?));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:3000").await?;
    axum::serve(listener, app).await?;
    Ok(())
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
