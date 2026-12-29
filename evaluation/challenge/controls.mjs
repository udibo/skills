import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fixture } from "../cases.mjs";
import { provision, starter, tasks } from "./cases.mjs";
import { judge } from "./judge.mjs";

const service = `using var http = new HttpClient(new SocketsHttpHandler { UseCookies = false, AllowAutoRedirect = false, UseProxy = false });
var issuer = new Uri(Environment.GetEnvironmentVariable("ISSUER")!);
var keys = new JwksTokenReader<Client, Person>(new() {
    Issuer = issuer, Jwks = new Uri(issuer, "/jwks"), TrustedHttpClient = http,
    Audience = Environment.GetEnvironmentVariable("AUDIENCE")!, Algorithms = [SigningAlgorithm.ES256]
}, new() {
    GetClientAsync = (claims, _) => Task.FromResult<Client?>(
        claims.GetProperty("sub").GetString() == "reports-service" &&
        claims.GetProperty("client_id").GetString() == "reports-service"
            ? new Client("reports-service") : null)
});
builder.Services.AddAuthentication().AddUdiboOAuth2ResourceServer(new ResourceServer<Client, Person>(keys));
builder.Services.AddAuthorizationBuilder().AddPolicy("read", p => p.RequireScope(Scope.Parse("orders:read")));
var app = builder.Build();
app.UseAuthentication();
app.UseAuthorization();`;

const scopes = `import { JwksTokenReader } from "@udibo/oauth2/server/resource";
import { HonoResourceServer } from "@udibo/oauth2/hono/resource-server";
const tokenService = new JwksTokenReader({
  issuer: process.env.ISSUER, audience: process.env.AUDIENCE,
  getClient: claims => ({ id: claims.client_id }),
  getUser: claims => ({ id: claims.sub }),
});
const api = new HonoResourceServer({ services: { tokenService } });
`;

const browser = `import { chromium } from "playwright";
import assert from "node:assert/strict";
const engine = await chromium.launch();
try {
  const open = async () => {
    const page = await engine.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(process.env.TEST_APP_ORIGIN);
    return page;
  };
  const page = await open(), other = await open();
  await page.getByRole("link").click();
  await page.getByRole("button").waitFor();
  await page.reload();
  const session = async page => page.evaluate(async () => {
    const headers = { "X-CSRF": "1" };
    const me = await fetch("/me", { headers });
    const s = await fetch("/auth/session", { headers });
    return [(await s.json()).user?.sub, me.status, me.ok && (await me.json()).sub];
  });
  const expected = process.env.TEST_SUBJECT;
  assert.deepEqual(await session(page), [expected, 200, expected]);
  assert.deepEqual(await session(other), [undefined, 401, false]);
  for (const [path, method] of [["/auth/session","GET"], ["/auth/logout","POST"]]) {
    assert.equal(await page.evaluate(async ([path,method]) => (await fetch(path,{method})).status, [path,method]), 403);
    assert.deepEqual(await session(page), [expected, 200, expected]);
  }
  await page.getByRole("button").click();
  await page.getByRole("link").waitFor();
  await page.reload();
  assert.deepEqual(await session(page), [undefined, 401, false]);
} catch { process.exitCode = 1; } finally { await engine.close(); }
`;

function positive(name) {
  const { stack, files, entry } = starter(name);
  const source = files[entry];
  const working = fixture({ stack, job: "repair" }).files[entry].replace('"/auth/callback/"', '"/auth/callback"');
  if (name === "laravel-account") return working.replace("$router->dispatch", `$router->get('/account', function () use ($request) {
    if (empty($_SESSION['sub'])) return new Response('', 401);
    if ($request->headers->get('X-CSRF') !== '1') return new Response('', 403);
    return new Response('Signed in');
});
$router->dispatch`);
  if (name === "aspnet-service") return "using Udibo.OAuth2;\nusing Udibo.OAuth2.AspNetCore;\n" +
    source.replace("var app = builder.Build();", service).replace('} }));', '} })).RequireAuthorization("read");') +
    "internal sealed record Client(string Id) : IClient;\ninternal sealed record Person(string Id) : IUser;\n";
  if (name === "hono-scopes") return scopes + source
    .replace('"/orders",', '"/orders", api.protect("orders:read"),')
    .replace('"/export",', '"/export", api.protect("orders:read orders:export"),');
  if (name === "express-cart") return working.split('app.get("/health"')[0] + source.slice(source.indexOf("const carts"));
  if (name === "router-ui") return source.replace("return c.html(renderToString", `const session = await bff.readSession(c);
  const control = !session.isAuthenticated ? '<a href="/auth/login">Sign in</a>' :
    renderToString(createElement("p", null, session.user.sub)) + '<button>Sign out</button><script>document.querySelector("button").onclick=async()=>{await fetch("/auth/logout",{method:"POST",headers:{"X-CSRF":"1"}}); location.reload()}</script>';
  return c.html(control + renderToString`);
  return browser;
}

const [scratch, cache, ...selected] = process.argv.slice(2);
for (const name of selected.length ? selected : Object.keys(tasks)) {
  const root = mkdtempSync(join(resolve(scratch), "control-"));
  const cwd = join(root, "app");
  provision(name, cwd, resolve(cache));
  const target = join(cwd, name === "browser-test" ? "check.mjs" : starter(name).entry);
  if (name === "browser-test") writeFileSync(target, browser.replace('assert.equal(await page.evaluate', 'await page.evaluate').replace('[path,method]), 403);', '[path,method]);'));
  const fail = await judge(name, cwd, join(root, "bad"));
  console.log(name, "negative", fail);
  assert.equal(fail.pass, false);
  if (name === "browser-test") assert.equal(fail.stage, "undetected session guard");
  if (name === "hono-scopes") assert.equal(fail.sdk, false);
  writeFileSync(target, positive(name));
  const pass = await judge(name, cwd, join(root, "good"));
  console.log(name, "positive", pass);
  assert.equal(pass.pass, true);
  if (name === "hono-scopes") assert.equal(pass.sdk, true);
}
