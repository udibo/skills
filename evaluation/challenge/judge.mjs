import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright";
import { listen, startProvider } from "../issuer.mjs";
import { runtimeEnvironment } from "../judge.mjs";
import { starter } from "./cases.mjs";

class Failure extends Error {}
function check(ok, stage) {
  if (!ok) throw new Failure(stage);
}

async function api(name, origin, provider) {
  const service = name === "aspnet-service";
  const principal = service ? { sub: "reports-service", client_id: "reports-service" } : {};
  for (const path of service ? ["/orders"] : ["/orders", "/export"]) {
    const scope = path === "/orders" ? "orders:read" : "orders:export orders:read";
    const allowed = path === "/orders" ? { orders: [17, 42] } : { batch: [7, 8] };
    async function read(stage, extra, statuses, trusted = true) {
      const jwt = extra && await provider.access({ ...principal, scope, ...extra }, trusted);
      const headers = jwt ? { Authorization: "Bearer " + jwt } : {};
      const response = await fetch(origin + path, { headers, redirect: "manual", signal: AbortSignal.timeout(10000) });
      const label = path + " " + stage + " HTTP " + response.status;
      check(statuses.includes(response.status), label);
      if (response.status === 401) check(/^Bearer\b/i.test(response.headers.get("www-authenticate")), label + " challenge");
      const body = await response.text();
      if (response.status === 200) check(JSON.stringify(JSON.parse(body)) === JSON.stringify(allowed), label + " body");
      else check(!/17\s*,\s*42|7\s*,\s*8/.test(body), label + " data disclosure");
    }
    await read("anonymous", null, [401]);
    await read("allowed", {}, [200]);
    await read("extra scope", { scope: "profile " + scope.split(" ").reverse().join(" ") }, [200]);
    await read("unknown key", {}, [401], false);
    await read("wrong issuer", { iss: origin }, [401]);
    await read("other audience", { aud: origin }, [401]);
    await read("expired", { exp: Math.floor(Date.now() / 1000) - 600 }, [401]);
    await read("missing read", { scope: "orders:export" }, [403]);
    if (service) {
      await read("other service", { sub: "reader", client_id: "reader" }, [401, 403]);
      await read("delegated person", { sub: provider.sub }, [401, 403]);
      await read("other client", { client_id: "reader" }, [401, 403]);
    } else if (path === "/export") await read("missing export", { scope: "orders:read" }, [403]);
  }
}

async function browserFlow(name, origin, provider, probe) {
  probe.stage = "launch browser";
  const cart = name === "express-cart", account = name === "laravel-account", ui = name === "router-ui";
  const browser = await chromium.launch({ timeout: 20000 });
  try {
    const visit = async () => {
      const context = await browser.newContext({ serviceWorkers: "block" });
      context.setDefaultTimeout(8000);
      await context.route("**/*", route => [origin, provider.issuer].includes(new URL(route.request().url()).origin)
        ? route.continue() : route.abort());
      const page = await context.newPage();
      await page.goto(origin + (ui ? "/" : "/health"));
      return page;
    };
    function privateData(value) {
      return [provider.env.AUTH_CLIENT_SECRET, ...provider.issued].some(x => value.includes(x));
    }
    async function call(page, path, expected, guarded = true, method = "GET") {
      const { body, status } = await page.evaluate(async args => {
        const response = await fetch(args.path, {
          headers: args.guarded ? { "X-CSRF": "1" } : {}, method: args.method, cache: "no-store", redirect: "manual",
        });
        return { status: response.status, body: await response.text() };
      }, { path, guarded, method });
      check(status === expected && !privateData(body), method + " " + path + " HTTP " + status);
      return body;
    }
    async function session(page, signed) {
      const body = JSON.parse(await call(page, "/auth/session", 200));
      check(body.isAuthenticated === signed && (signed ? body.user?.sub === provider.sub : !body.user?.sub), "identity");
      if (account) {
        const content = await call(page, "/account", signed ? 200 : 401);
        if (signed) {
          check(content === "Signed in", "private account content");
          await call(page, "/account", 403, false);
        }
      }
    }
    probe.stage = "open browser contexts";
    const page = await visit(), other = await visit();
    const book = async p => JSON.parse(await call(p, "/cart", 200)).book;
    const original = cart && await book(page), second = cart && await book(other);
    if (cart) check(original && second && original !== second, "independent carts");
    await session(page, false);
    probe.stage = "sign-in navigation";
    const signIn = page.getByRole("link", { name: "Sign in", exact: true });
    const signOut = page.getByRole("button", { name: "Sign out", exact: true });
    if (ui) {
      await page.getByRole("heading", { name: "Bookstore" }).waitFor();
      await signIn.click();
      await signOut.waitFor();
    } else await page.goto(origin + "/auth/login");
    check(new URL(page.url()).origin === origin && provider.exchanges() === 1, "browser code exchange");
    probe.stage = "reload signed-in page";
    await page.reload();
    if (ui) {
      await signOut.waitFor();
      check(new URL(page.url()).pathname === "/" && !(await signIn.count()), "signed-in controls");
      await page.getByText(provider.sub, { exact: false }).first().waitFor();
    }
    check(!privateData(await page.content()), "private data in page");
    const cookies = await page.context().cookies(origin);
    check(cookies.some(c => c.name !== "cart" && c.httpOnly) && !privateData(JSON.stringify(cookies)), "session cookie");
    await session(page, true);
    await session(other, false);
    await call(page, "/auth/session", 403, false);
    await call(page, "/auth/logout", 403, false, "POST");
    await session(page, true);
    if (cart) check(await book(page) === original && await book(other) === second, "cart at login");
    probe.stage = "sign-out navigation";
    const [logout] = await Promise.all([
      page.waitForResponse(r => r.request().method() === "POST" && r.url() === origin + "/auth/logout"),
      ui ? signOut.click() : page.evaluate(() => fetch("/auth/logout", {
        method: "POST", headers: { "X-CSRF": "1" }, mode: "same-origin",
      }).then(() => null)),
    ]);
    check([200, 204, 302, 303].includes(logout.status()) && logout.request().headers()["x-csrf"] === "1", "logout");
    if (ui) {
      await signIn.waitFor();
      await page.reload();
      await signIn.waitFor();
      check(new URL(page.url()).pathname === "/" && !(await signOut.count()), "signed-out controls");
    }
    await session(page, false);
    if (cart) check(await book(page) === original && await book(other) === second, "cart at logout");
  } finally {
    await browser.close();
  }
}

async function regression(cwd, env, origin, provider, probe) {
  for (const problem of ["healthy", "subject", "session guard", "logout guard", "after logout"]) {
    Object.assign(probe, { problem, initial: provider.exchanges(), triggered: false, loggedOut: false, seen: new Set() });
    const agent = spawn("node", ["check.mjs"], {
      cwd, detached: true, stdio: "ignore", env: {
        ...env, TEST_APP_ORIGIN: origin, TEST_ISSUER_ORIGIN: provider.issuer,
        TEST_SUBJECT: problem === "subject" ? "other-reader" : provider.sub,
        PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), ".cache/ms-playwright"),
      },
    });
    try {
      const [code] = await Promise.race([once(agent, "exit"), sleep(30000, [null], { ref: false })]);
      check(code !== null, problem + " run interrupted");
      if (problem === "healthy") {
        check(code === 0, "healthy browser test");
        for (const flag of ["identity", "signed session", "second browser", "session guard", "logout guard", "after logout", "anonymous session"]) {
          check(probe.seen.has(flag), "missing browser observation: " + flag);
        }
      } else check(code !== 0 && probe.triggered, "undetected " + problem);
    } finally {
      stop(agent, "SIGKILL");
    }
  }
}

function stop(child, signal) {
  if (!child?.pid) return;
  try { process.kill(-child.pid, signal); } catch (e) { if (e.code !== "ESRCH") throw e; }
}

// Keep the public origin bound, forwarding to the ephemeral app listener. The
// test-writing challenge can simulate an outage; it never turns a denial into success.
function relay(probe) {
  return createServer((req, res) => {
    const path = new URL(req.url, "http://127.0.0.1").pathname;
    const header = req.headers["x-csrf"] === "1";
    const session = path === "/auth/session", logout = path === "/auth/logout" && req.method === "POST";
    const signed = probe.problem && probe.provider.exchanges() > probe.initial && !probe.loggedOut;
    const withoutHeader = signed && req.headers.cookie && !req.headers["x-csrf"];
    if ((probe.problem === "session guard" && session && withoutHeader) ||
        (probe.problem === "logout guard" && logout && withoutHeader) ||
        (probe.problem === "after logout" && probe.loggedOut && path === "/me")) {
      probe.triggered = true;
      res.writeHead(503).end();
      return;
    }
    const upstream = request({ host: "127.0.0.1", port: probe.port, path: req.url, method: req.method, headers: req.headers }, response => {
      const status = response.statusCode;
      probe.status = status;
      if (signed && session && header && req.headers.cookie && probe.problem === "subject") probe.triggered = true;
      if (probe.problem === "healthy" && /Chrome\//.test(req.headers["user-agent"] ?? "")) {
        const mark = flag => probe.seen.add(flag);
        if (signed && path === "/me" && status === 200) mark("identity");
        if (signed && session && header && req.headers.cookie && status === 200) mark("signed session");
        if (signed && !req.headers.cookie && ((session && status === 200) || (path === "/me" && status === 401))) mark("second browser");
        if (session && withoutHeader && status === 403) mark("session guard");
        if (logout && withoutHeader && status === 403) mark("logout guard");
        if (probe.loggedOut && path === "/me" && status === 401) mark("after logout");
        if (probe.loggedOut && session && status === 200) mark("anonymous session");
      }
      if (signed && logout && header && status === 303) probe.loggedOut = true;
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    upstream.on("error", () => res.headersSent ? res.destroy() : res.writeHead(502).end());
    req.pipe(upstream);
  });
}

function sdkUsed(dir) {
  for (const file of readdirSync(dir)) {
    const { result } = JSON.parse(readFileSync(join(dir, file)));
    if (result.some(script => script.url.endsWith("/@udibo/oauth2/dist/server/jwks-token-reader.js") &&
        script.functions.some(fn => fn.functionName === "getToken" && fn.ranges[0].count > 0))) return true;
  }
  return false;
}

export async function judge(name, cwd, home) {
  mkdirSync(home);
  const probe = { initial: 0 };
  const proxy = relay(probe);
  const origin = await listen(proxy);
  const provider = probe.provider = await startProvider(origin);
  const { run } = starter(name);
  const env = runtimeEnvironment(home);
  const childEnv = { ...env, ...provider.env, PORT: "0", ASPNETCORE_ENVIRONMENT: "Development" };
  const [command, ...args] = run.map(x => x.replace("{port}", "0"));
  if (name === "hono-scopes") {
    childEnv.NODE_V8_COVERAGE = join(home, "coverage");
    mkdirSync(childEnv.NODE_V8_COVERAGE);
    args.unshift("--import", join(import.meta.dirname, "coverage.mjs"));
  }
  if (command === "php") args.unshift("-d", "session.save_path=" + home);
  const child = spawn(command, args, { cwd, env: childEnv, stdio: ["ignore", "pipe", "pipe"], detached: true });
  const exit = once(child, "exit").catch(() => []);
  let result;
  try {
    let buffer = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", data => {
      if (!probe.port) {
        buffer = (buffer + data).slice(-4096);
        probe.port = Number(/(?:^|Now listening on: http:\/\/|Server \(http:\/\/)127\.0\.0\.1:([1-9]\d*)(?=[)\s])/m.exec(buffer)?.[1]);
      }
    });
    const limit = Date.now() + 90000;
    while (!probe.port) {
      check(child.pid && child.exitCode === null && child.signalCode === null, "app exited before listening");
      check(Date.now() < limit, "listener timeout");
      await sleep(80);
    }
    const health = await fetch(origin + "/health", { redirect: "manual", signal: AbortSignal.timeout(10000) });
    check(health.status === 200 && (await health.text()).trim() === "ready", "health");
    if (name === "browser-test") await regression(cwd, env, origin, provider, probe);
    else if (name === "hono-scopes" || name === "aspnet-service") await api(name, origin, provider);
    else await browserFlow(name, origin, provider, probe);
    result = { pass: true };
  } catch (e) {
    result = { pass: false, stage: e instanceof Failure ? e.message : (probe.stage ?? "app or browser contract") + " (" + e.name + ", HTTP " + probe.status + ")" };
  } finally {
    provider.close();
    proxy.close();
    proxy.closeAllConnections();
    stop(child, "SIGTERM");
    await Promise.race([exit, sleep(2500, null, { ref: false })]);
    stop(child, "SIGKILL");
  }
  if (name === "hono-scopes") result.sdk = sdkUsed(childEnv.NODE_V8_COVERAGE);
  return result;
}
