# Local Playwright example

Use a trusted, loopback-only test supervisor. It supplies `TEST_APP_ORIGIN`
and `TEST_ISSUER_ORIGIN` from separate disposable listeners, each in the
form `http://127.0.0.1:<port>`. Keep external network access blocked for the
whole test, including redirect hops. Use per-run private settings only in
the server fixture.

This example expects a **Sign in** link on the home page, a local issuer
set to authenticate fictional subject `user-1`, callback `/auth/callback`,
and a **Sign out** button that posts with `X-CSRF: 1` and returns home.
`/me` returns the app user's `sub` as JSON or 401. `/orders` accepts only
bearer access tokens. Use the project's own selectors and assertions.
Leave out the orders checks for a project without a bearer API.

```js title="tests/sign-in.mjs"
import assert from "node:assert/strict";
import { chromium } from "playwright";

function loopback(value) {
  const url = new URL(value);
  assert.equal(url.origin, value);
  assert.equal(url.protocol, "http:");
  assert.equal(url.hostname, "127.0.0.1");
  assert.ok(url.port);
  return value;
}

let browser;
let stage = "local configuration";
try {
  const app = loopback(process.argv[2]);
  const issuer = loopback(process.argv[3]);
  assert.notEqual(app, issuer);
  stage = "launch Chromium";
  browser = await chromium.launch();

  async function visit() {
    const context = await browser.newContext({ serviceWorkers: "block" });
    context.setDefaultTimeout(10_000);
    await context.route("**/*", route =>
      [app, issuer].includes(new URL(route.request().url()).origin)
        ? route.continue() : route.abort());
    const page = await context.newPage();
    await page.goto(app);
    await page.getByRole("link", { name: "Sign in" }).waitFor();
    return page;
  }

  async function checkSession(page, signedIn) {
    const matches = await page.evaluate(async expected => {
      const session = await fetch("/auth/session", {
        headers: { "X-CSRF": "1" }, redirect: "error", cache: "no-store",
      });
      const me = await fetch("/me", { redirect: "error", cache: "no-store" });
      if (session.status !== 200) return false;
      const { isAuthenticated, user } = await session.json();
      if (isAuthenticated !== expected) return false;
      if (!expected) return user === null && me.status === 401;
      return user?.sub === "user-1" && me.status === 200 &&
        (await me.json()).sub === "user-1";
    }, signedIn);
    assert.ok(matches);
  }

  stage = "anonymous access";
  const first = await visit();
  const second = await visit();
  await checkSession(first, false);
  await checkSession(second, false);

  stage = "issuer and callback";
  let sawIssuer = false;
  let sawCallback = false;
  first.on("request", request => {
    if (!request.isNavigationRequest() || request.frame() !== first.mainFrame()) return;
    const url = new URL(request.url());
    if (url.origin === issuer) sawIssuer = true;
    if (sawIssuer && url.origin === app && url.pathname === "/auth/callback")
      sawCallback = true;
  });
  await first.getByRole("link", { name: "Sign in" }).click();
  const signOut = first.getByRole("button", { name: "Sign out" });
  await signOut.waitFor();
  assert.ok(sawCallback);
  stage = "signed-in identity after reload";
  await first.reload();
  await checkSession(first, true);
  stage = "independent second browser context";
  await checkSession(second, false);

  for (const [path, method] of [["/auth/session", "GET"], ["/auth/logout", "POST"]]) {
    stage = method + " " + path + " without CSRF header";
    const refused = await first.evaluate(async ([path, method]) => {
      const response = await fetch(path, { method, redirect: "error" });
      return response.status === 403 &&
        (await response.json()).error === "csrf_validation_failed";
    }, [path, method]);
    assert.ok(refused);
    await checkSession(first, true);
  }

  stage = "cookie alone on bearer API";
  assert.ok(await first.evaluate(async () => {
    const response = await fetch("/orders", { redirect: "error" });
    return response.status === 401 &&
      /^Bearer\b/i.test(response.headers.get("www-authenticate"));
  }));

  stage = "sign out";
  const [logout] = await Promise.all([
    first.waitForResponse(r => r.url() === app + "/auth/logout" &&
      r.request().method() === "POST"),
    signOut.click(),
  ]);
  assert.equal(logout.status(), 303);
  await first.getByRole("link", { name: "Sign in" }).waitFor();
  stage = "protected access after logout";
  await first.reload();
  await checkSession(first, false);
} catch {
  console.error("Failed at " + stage);
  process.exitCode = 1;
} finally {
  await browser?.close();
}
```

Run within that supervisor. A nonzero exit identifies the failing stage.

```sh
node tests/sign-in.mjs "$TEST_APP_ORIGIN" "$TEST_ISSUER_ORIGIN"
```

## A manual redirect after a logout POST

The example above observes a followed 303. With request routing and
`redirect: "manual"`, Chromium can apply the response cookies and return
an opaque redirect without a Playwright response event. Keep the host
allowlist and the application's redirect policy intact.

For that client only, replace the block from `const [logout]` through
the 303 assertion with this request check. Arm it before clicking.

```js
const [logoutRequest] = await Promise.all([
  first.waitForRequest(r => r.url() === app + "/auth/logout" && r.method() === "POST"),
  signOut.click(),
]);
assert.ok(logoutRequest.headers()["x-csrf"] === "1");
assert.ok(logoutRequest.headers().origin === app);
```

In the local server fixture, record only method, path and status after
routing. **Require the guarded POST to return 303 there** and retain
the earlier unguarded 403. Keep the UI, reload, session and protected
401 assertions. Neither an opaque redirect nor a button change proves
logout. Fail on an unavailable session service. Do not log headers.

## Bearer API checks in the server test

Import this helper into the local server test. Call
`await checkOrders(appOrigin, samples)` with short-lived access tokens
issued for fictional users by the fixture. Generate an expired sample
with a test clock, a different audience with a second test client, and
a narrower scope by omitting `orders:read`. The permitted response in
this example identifies the fixture client `orders-app`. Adapt that
assertion to the allowed data. Never send tokens to the page or log them.

```js title="tests/check-orders.mjs"
import assert from "node:assert/strict";

export async function checkOrders(app, samples) {
  const url = new URL(app);
  assert.ok(url.origin === app && url.protocol === "http:" &&
    url.hostname === "127.0.0.1" && url.port);
  for (const [name, expected] of [
    ["missing", 401], ["invalid", 401], ["expired", 401],
    ["otherAudience", 401], ["narrow", 403], ["permitted", 200],
  ]) {
    const headers = {};
    if (name !== "missing") {
      assert.ok(typeof samples[name] === "string" && samples[name].length > 0, name);
      headers.Authorization = "Bearer " + samples[name];
    }
    const response = await fetch(app + "/orders", {
      headers, redirect: "error", signal: AbortSignal.timeout(5_000),
    });
    assert.equal(response.status, expected, name);
    if (expected === 401)
      assert.ok(/^Bearer\b/i.test(response.headers.get("www-authenticate") ?? ""), name);
    if (expected === 200) assert.ok((await response.json()).client === "orders-app");
    else await response.body?.cancel();
  }
}
```
