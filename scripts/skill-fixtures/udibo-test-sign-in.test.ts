import { randomUUID } from "node:crypto";
import { once } from "node:events";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { serve } from "@hono/node-server";
import { DirectClient } from "@udibo/oauth2/client";
import { HonoBff, MemoryAuthRequestStorageFactory, MemorySessionStore } from "@udibo/oauth2/hono/bff";
import { HonoResourceServer } from "@udibo/oauth2/hono/resource-server";
import { JwksTokenReader } from "@udibo/oauth2/server/resource";
import { createFakeTenant, ManualClock } from "@udibo/oauth2/testing";
import { Hono } from "hono";
import { afterEach, describe, expect, test } from "vitest";

import { fixtureProject, pinProblems, readSkillDocument, runNode, stopAllProcesses, writeFileBlocks } from "../lib/fixture.ts";

const ROOT = path.resolve(import.meta.dirname, "../..");
const document = await readSkillDocument(path.join(ROOT, "skills", "udibo-test-sign-in"));
const install = "npm install --save-dev --save-exact playwright@1.65.1";
const browserFile = "tests/sign-in.mjs";
const apiFile = "tests/check-orders.mjs";

async function listen(app: Hono) {
  const server = serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch, overrideGlobalObjects: false });
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("expected a loopback listener");
  return { origin: `http://127.0.0.1:${address.port}`, [Symbol.asyncDispose]: () => server[Symbol.asyncDispose]() };
}

// The app and issuer stay bound while their assigned origins are registered. Record
// only route names and outcomes, never query strings, cookies, tokens or bodies.
async function fixture(subject = "user-1") {
  const resources = new AsyncDisposableStack();
  try {
    const provider = new Hono();
    const app = new Hono();
    const { origin: issuer } = resources.use(await listen(provider));
    const { origin } = resources.use(await listen(app));
    const clock = new ManualClock();
    const tenant = await createFakeTenant({ issuer, clock });
    provider.all("*", (c) => tenant.fetch(c.req.raw));
    await tenant.addUser({ id: subject, username: "fable" });
    tenant.signInAs(subject);
    const clientId = "orders-app";
    const clientSecret = randomUUID();
    const redirectUri = origin + "/auth/callback";
    await tenant.addClient({
      id: clientId, secret: clientSecret, redirectUris: [redirectUri], accessTokenFormat: "jwt", audience: "orders-api",
    });
    await tenant.addClient({ id: "warehouse-app", accessTokenFormat: "jwt", audience: "warehouse-api" });
    const bff = new HonoBff({
      client: new DirectClient({ issuer, clientId, clientSecret, redirectUri }),
      scope: "openid profile",
      cookie: { name: "local_test_session", secure: false },
      sessionStore: new MemorySessionStore(),
      authRequestStorage: new MemoryAuthRequestStorageFactory(),
    });
    const outcomes: string[] = [];
    app.use("*", async (c, next) => {
      await next();
      outcomes.push(`${c.req.method} ${c.req.path} ${c.res.status}`);
    });
    app.route("/auth", bff.routes());
    app.get("/", async (c) => {
      c.header("Cache-Control", "private, no-store");
      const session = await bff.readSession(c);
      if (!session.isAuthenticated) return c.html('<a href="/auth/login">Sign in</a>');
      return c.html(`<button>Sign out</button>
        <script>
          document.querySelector("button").onclick = async () => {
            const response = await fetch("/auth/logout", { method: "POST", headers: { "X-CSRF": "1" } });
            if (response.ok) location.reload();
          };
        </script>`);
    });
    app.get("/me", async (c) => {
      c.header("Cache-Control", "private, no-store");
      const session = await bff.readSession(c);
      if (!session.isAuthenticated || !session.user) return c.body(null, 401);
      return c.json({ sub: session.user.sub });
    });
    const tokenService = new JwksTokenReader({
      issuer, audience: "orders-api",
      getClient: (claims) => {
        if (!claims.client_id) throw new Error("validated token lacks a client ID");
        return { id: claims.client_id };
      },
      getUser: (claims) => claims.sub === subject ? { id: subject } : undefined,
    });
    const api = new HonoResourceServer({ services: { tokenService } });
    app.get("/orders", api.protect("orders:read"), (c) => c.json({ client: api.getContext(c).client.id }));

    return { issuer, origin, outcomes, tenant, clock, [Symbol.asyncDispose]: () => resources.disposeAsync() };
  } catch (error) {
    await resources.disposeAsync();
    throw error;
  }
}

async function browserTest(origin: string, issuer: string) {
  await using project = await fixtureProject(ROOT);
  await writeFileBlocks(project.path, document.files);
  return await runNode([browserFile, origin, issuer], {
    cwd: project.path,
    env: {
      HOME: process.env.HOME,
      PATH: process.env.PATH,
      PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH,
    },
    timeoutMs: 45_000,
  });
}

afterEach(stopAllProcesses);

describe("udibo-test-sign-in", () => {
  test("replays every command and file with the pinned browser library", async () => {
    expect(document.commands.map((command) => command.text)).toEqual([install, `node ${browserFile} "$TEST_APP_ORIGIN" "$TEST_ISSUER_ORIGIN"`]);
    expect(document.files.map((file) => file.path)).toEqual([browserFile, apiFile]);
    expect(await pinProblems(ROOT, document)).toEqual([]);
  });

  test("drives a real browser through the callback, CSRF refusals, isolation and logout", async () => {
    await using local = await fixture();
    const result = await browserTest(local.origin, local.issuer);
    expect(result).toEqual({ code: 0, signal: null, timedOut: false, stdout: "", stderr: "" });
    expect(local.outcomes.filter((event) => !event.startsWith("GET / "))).toEqual([
      "GET /auth/session 200", "GET /me 401",
      "GET /auth/session 200", "GET /me 401",
      "GET /auth/login 302", "GET /auth/callback 302",
      "GET /auth/session 200", "GET /me 200",
      "GET /auth/session 200", "GET /me 401",
      "GET /auth/session 403", "GET /auth/session 200", "GET /me 200",
      "POST /auth/logout 403", "GET /auth/session 200", "GET /me 200",
      "GET /orders 401", "POST /auth/logout 303",
      "GET /auth/session 200", "GET /me 401",
    ]);
  }, 60_000);

  test("a successful login as a different fictional subject fails without printing private data", async () => {
    await using local = await fixture("user-2");
    expect(await browserTest(local.origin, local.issuer)).toEqual({
      code: 1, signal: null, timedOut: false, stdout: "", stderr: "Failed at signed-in identity after reload\n",
    });
    expect(local.outcomes).toContain("GET /auth/callback 302");
    expect(local.outcomes).toContain("GET /me 200");
  }, 60_000);

  test("rejects a nonlocal origin before opening a browser", async () => {
    expect(await browserTest("https://example.invalid", "https://issuer.invalid")).toEqual({
      code: 1, signal: null, timedOut: false, stdout: "", stderr: "Failed at local configuration\n",
    });
  }, 60_000);

  test("exercises the API helper with local issuer tokens and the actual resource server", async () => {
    await using project = await fixtureProject(ROOT);
    await writeFileBlocks(project.path, document.files);
    const { checkOrders } = await import(pathToFileURL(path.join(project.path, apiFile)).href) as {
      checkOrders: (origin: string, samples: Record<string, string>) => Promise<void>;
    };
    await using local = await fixture();
    const issue = (clientId = "orders-app", scope = "orders:read") =>
      local.tenant.issueAccessToken({ clientId, userId: "user-1", scope });
    local.clock.set(Date.now() - 86_400_000);
    const expired = await issue();
    local.clock.set(Date.now());
    const samples = {
      invalid: "invalid-local-sample",
      expired,
      otherAudience: await issue("warehouse-app"),
      narrow: await issue("orders-app", "openid"),
      permitted: await issue(),
    };
    await checkOrders(local.origin, samples);
    expect(local.outcomes).toEqual([
      "GET /orders 401", "GET /orders 401", "GET /orders 401", "GET /orders 401",
      "GET /orders 403", "GET /orders 200",
    ]);
    await expect(checkOrders(local.origin, { ...samples, narrow: samples.permitted })).rejects.toThrow("narrow");
  }, 30_000);
});
