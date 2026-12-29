# Laravel

**Versions** · `udibo/oauth2` 0.9.0, Illuminate Routing 13.46.0. Preserve the application's lockfile. Discuss any version change first.
Source snapshot · udibo/oauth2 tag 0.137.1, php/docs/guides, add-sign-in.md and protect-an-api.md, with laravel.md.
Adapt the relevant excerpt to the existing routes, models and server configuration.
Replace sample origins, scope names and paths with the registered values.

## Local provider

The PHP sign-in guide uses Nyholm Psr17Factory for both messages and
streams. For a local app and issuer pinned to literal loopback addresses
and known ports, use an isolated HTTP configuration. Keep redirects
disabled, make the clock implement Psr ClockInterface, use a private
high-entropy key stable across requests and set `secure: false` only on
the local HTTP BFF. Use HTTPS with secure cookies in deployment.

```php
$http = new ClientHttp(new GuzzleHttp\Client(['allow_redirects' => false]),
    $factory, $factory, allowPrivateNetwork: true);
$bff = new Bff(
    $origin, $issuer, $clientId, $http, $clock, $factory, $factory,
    new EncryptedCookieAuthRequestStorage($key, $origin . '/login', $clock),
    new EncryptedCookieSessionStore($key, $origin . '/session', $clock),
    clientSecret: $secret, scope: new Scope('openid profile'), secure: false,
);
```

Where installed, use the Symfony bridge to convert requests and responses.
If routing without the full Laravel kernel, preserve the configured
Illuminate callable dispatcher and any existing middleware.

## Browser sign-in

Register a singleton `Udibo\OAuth2\Bff\Bff` with the trusted app origin,
issuer, client ID, ClientHttp, clock and PSR factories. Use separate key
contexts for EncryptedCookieAuthRequestStorage and EncryptedCookieSessionStore.
Set `clientSecret` through Secret and `scope` through Scope. Use the app's
existing PSR-7 conversion. The example below assumes Symfony's PSR HTTP
message bridge and Nyholm's PSR-17 factory. In a standalone router bind
the current Illuminate request in the container before dispatch.

```php
use Illuminate\Http\Request;
use Symfony\Bridge\PsrHttpMessage\Factory\{HttpFoundationFactory, PsrHttpFactory};

$handle = function (Request $request) use ($factory, $bff) {
    $bridge = new PsrHttpFactory($factory, $factory, $factory, $factory);
    $psr = $bridge->createRequest($request);
    return (new HttpFoundationFactory())->createResponse($bff->handle($psr));
};
$router->get('/auth/login', $handle);
$router->get('/auth/callback', $handle);
$router->get('/auth/session', $handle);
$router->post('/auth/logout', $handle);
```

Keep the app's Laravel middleware, web CSRF checks, fixed redirects and
secure cookies. Preserve the raw Cookie header and every Set-Cookie field.
Send `X-CSRF: 1` from the same-origin browser on session reads and logout.
Never add the header for the caller on the server.

For an app-owned session check, type the callback with Symfony's response
base. Both Laravel's plain response and its JSON response extend that base.
Declaring `Illuminate\Http\Response` would turn a JSON refusal into a type
error and a 500. This GET example uses Nyholm directly to pass the original
headers to `readSession` and returns only a sign-in indicator.

```php
use Illuminate\Http\JsonResponse;
use Nyholm\Psr7\ServerRequest;
use Symfony\Component\HttpFoundation\Response as HttpResponse;

$router->get('/account', function (\Illuminate\Http\Request $request) use ($origin, $bff): HttpResponse {
    $headers = ['Cache-Control' => 'private, no-store', 'Vary' => 'Cookie'];
    $psr = new ServerRequest('GET', $origin . '/account', $request->headers->all());
    try {
        $state = $bff->readSession($psr);
    } catch (\Udibo\OAuth2\OAuth2Error) {
        return new JsonResponse(['error' => 'invalid_session'], 401, $headers);
    }
    if (!$state->isAuthenticated) {
        return new JsonResponse(['error' => 'sign_in_required'], 401, $headers);
    }
    if ($request->headers->all('X-CSRF') !== ['1']) {
        return new JsonResponse(['error' => 'csrf_validation_failed'], 403, $headers);
    }
    return new \Illuminate\Http\Response('Signed in', 200, $headers);
});
```

Check that no session gets 401, a valid session without the expected
header gets 403, and both together get 200. `readSession` gives a snapshot
without refreshing tokens. Use `$bff->protect($server, $scope)` for an API
that accepts sessions and bearer tokens. Keep bearer-only routes separate.

## Protected API

Convert the protected request to PSR-7 and put the PSR-15 resource server
before the application handler. Use the registered JWKS address from trusted
discovery and the configured signing algorithm. Map the verified context
from `AuthenticatedContext::class` to the record policy.

```php
$reader = new JwksTokenReader(
    $http,
    $clock, $issuer, $api, $jwksUri,
    TokenProjection::standard(), ['ES256'],
);
$server = new ResourceServer(
    $reader, $clock, $factory, $factory, requiredScope: new Scope('reports:read'),
);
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
