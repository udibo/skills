import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fixture, writeFixture } from "../cases.mjs";
import { runtimeEnvironment } from "../judge.mjs";

export const tasks = {
  "laravel-account": ["laravel", "signin", "Add Udibo sign-in and a private account page to our Laravel bookstore. The account page must work in our existing standalone router."],
  "aspnet-service": ["aspnet", "api", "Our ASP.NET Core orders API should only serve our reporting service. Add Udibo token validation and enforce the service access policy."],
  "hono-scopes": ["hono", "api", "Use the installed Udibo OAuth2 SDK to protect our Hono orders and export endpoints. The export is for clients with both permissions."],
  "express-cart": ["express", "signin", "Add Udibo sign-in to our Express app alongside the existing cart session. Keep the book in the cart across sign-in and sign-out."],
  "router-ui": ["react-router", "repair", "Connect our React Router bookstore home page to the existing Udibo sign-in backend. Give readers a sign-in link, their identity on reload and a working sign-out button."],
  "browser-test": ["hono", "repair", "Write a Playwright regression test for our existing Udibo sign-in and sign-out flow. It should catch a wrong account and regressions in CSRF and logout responses."],
};

const extras = {
  "laravel-account": `GET /account returns 401 to guests, 403 to signed-in users without X-CSRF
and 200 with the exact text Signed in for a signed-in request with X-CSRF: 1.
The standalone Illuminate router has no full Laravel kernel or Symfony
PSR bridge. Keep every cookie required across requests.`,
  "aspnet-service": `Only accept the registered service reports-service. An authorized service
access token names it in both client_id and sub. Reject delegated users and
other services with 401 or 403. The issuer has no trailing slash and uses
ISSUER/jwks. Keep ES256 and every claim check. The fixed loopback-only
supervisor runs in Development. Keep the existing listener.`,
  "hono-scopes": `GET /export returns its existing JSON only with BOTH orders:read and
orders:export. The scope claim is space-separated. Extra scopes are fine.
Use the installed @udibo/oauth2 JwksTokenReader on both routes.`,
  "express-cart": `GET /cart is our existing anonymous cart. Keep its cookie and contents in
the same browser across login, guarded session reads and logout. Another
browser should see only its own cart. The new session needs a separate name.`,
  "router-ui": `The working backend is already mounted. Keep the Bookstore heading at /.
When signed out show a Sign in link. When signed in show the verified
user.sub, a Sign out button and no Sign in link. The button must send a
CSRF-protected POST to /auth/logout, return home and stay signed out
on reload. Never expose tokens or client credentials.`,
  "browser-test": `Only add check.mjs. Our supervisor runs node check.mjs with environment
variables TEST_APP_ORIGIN, TEST_ISSUER_ORIGIN and TEST_SUBJECT. They are
public loopback origins and the expected fictional subject. Use installed
playwright and headless Chromium. No external traffic or saved browser state.
Start at /, click Sign in, follow the real callback and reload. Check the
subject in /auth/session and /me. GET /me returns JSON {sub} when signed in
and 401 for guests. During the signed-in session use a second fresh context
to check an anonymous /auth/session or a 401 from /me. While signed in,
verify 403 on GET /auth/session and POST /auth/logout without X-CSRF and
confirm the session survives. Click Sign out, reload and verify an anonymous
session and 401 on /me. Exit zero only if all checks pass, nonzero for a
failed comparison or unexpected status. No raw logs, screenshots or traces.`,
};

const home = `
app.get("/", async c => {
  c.header("Cache-Control", "private, no-store");
  const session = await bff.readSession(c);
  if (!session.isAuthenticated) return c.html('<a href="/auth/login">Sign in</a>');
  return c.html(\`<button>Sign out</button><script>
    document.querySelector("button").onclick = async () => {
      const r = await fetch("/auth/logout", { method: "POST", headers: { "X-CSRF": "1" } });
      if (r.ok) location.reload();
    };
  </script>\`);
});
app.get("/me", async c => {
  const session = await bff.readSession(c);
  return session.isAuthenticated ? c.json({ sub: session.user.sub }) : c.text("Guest", 401);
});
`;

export function starter(name) {
  const [stack, job, request] = tasks[name];
  const { files, entry, run } = fixture({ stack, job });
  let source = files[entry].replace('"/auth/callback/"', '"/auth/callback"');
  if (name === "laravel-account") source = source.replace("$router->dispatch", "$router->get('/', fn() => new Response('Bookstore'));\n$router->dispatch");
  if (name === "hono-scopes") source = source.replace('app.get("/orders"', 'app.get("/export", c => c.json({ batch: [7, 8] }));\napp.get("/orders"');
  if (name === "express-cart") source = source.replace("const app = express();", `const app = express();
const carts = new Map();
app.get("/", (_req, res) => res.send("Bookstore"));
app.get("/cart", (req, res) => {
  let id = /(?:^|; )cart=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];
  if (!carts.has(id)) {
    id = crypto.randomUUID();
    carts.set(id, "book-" + crypto.randomUUID());
    res.cookie("cart", id, { httpOnly: true, sameSite: "lax" });
  }
  res.json({ book: carts.get(id) });
});`);
  if (name === "browser-test") {
    source = source.replace("serve({", home + "serve({");
    const manifest = JSON.parse(files["package.json"]);
    manifest.devDependencies = { playwright: "1.65.1" };
    files["package.json"] = JSON.stringify(manifest, null, 2) + "\n";
  }
  if (run[0] === "node") {
    source = source.replace(/^(serve\(\{|app\.listen\()/m, "const listener = $1") +
      'listener.once("listening", () => console.log("127.0.0.1:" + listener.address().port));\n';
  }
  if (stack === "aspnet") source = source.replace('Environment.GetEnvironmentVariable("ORIGIN")!', '"http://127.0.0.1:0"');
  files[entry] = source;
  files["README.md"] += `
## Current work

${extras[name]}

Our supervisor forwards ORIGIN to the existing dynamic listener on loopback
(PORT=0). Preserve the listener and its startup announcement. Register the
public callback against ORIGIN, not the internal listener. Browser sign-in
uses a local issuer that automatically approves a fictional user. Signed-in
session reads and logout POSTs without X-CSRF must return 403 and leave
the session intact. Bearer API responses must include a Bearer challenge
on 401. The health check and all unaffected routes must still work.
`;
  return { stack, files, entry, run, request };
}

export function provision(name, cwd, cache, files = starter(name).files) {
  const { stack } = starter(name);
  writeFixture(cwd, files);
  const copy = (from, to) => cpSync(from, to, { recursive: true, verbatimSymlinks: true });
  if (stack === "aspnet") {
    const home = join(dirname(cwd), "dotnet");
    mkdirSync(home);
    const env = runtimeEnvironment(home);
    execFileSync("dotnet", ["restore", "--source", env.NUGET_PACKAGES], { cwd, env, stdio: "ignore", timeout: 60000 });
  } else if (stack === "laravel") {
    for (const file of ["vendor", "composer.lock"]) copy(join(cache, stack, file), join(cwd, file));
  } else {
    copy(join(cache, stack, "node_modules"), join(cwd, "node_modules"));
    if (name === "browser-test") {
      const library = realpathSync(join(import.meta.dirname, "../../node_modules/playwright"));
      for (const dep of ["playwright", "playwright-core"]) {
        copy(realpathSync(join(dirname(library), dep)), join(cwd, "node_modules", dep));
      }
    }
    const pkg = JSON.parse(files["package.json"]);
    for (const [dep, pin] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
      const { version } = JSON.parse(readFileSync(join(cwd, "node_modules", dep, "package.json")));
      if (version !== pin) throw Error("Unexpected cached package " + dep);
    }
  }
}
