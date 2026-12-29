import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { serve } from "@hono/node-server";
import { DirectClient } from "@udibo/oauth2/client";
import { HonoBff, MemoryAuthRequestStorageFactory, MemorySessionStore } from "@udibo/oauth2/hono/bff";
import { HonoResourceServer } from "@udibo/oauth2/hono/resource-server";
import { JwksTokenReader } from "@udibo/oauth2/server/resource";
import { createFakeTenant } from "@udibo/oauth2/testing";
import { build } from "esbuild";
import { Hono } from "hono";
import { chromium } from "playwright";
import { compile } from "svelte/compiler";
import { expect, test } from "vitest";
import { compileScript, parse } from "vue/compiler-sfc";

import { fixtureProject, readSkillDocument, writeFileBlocks } from "../lib/fixture.ts";

const root = path.resolve(import.meta.dirname, "../..");
const directory = path.join(root, "skills/udibo-connect-frontend");
const skill = await readSkillDocument(directory);
const pages = [
  ["nuxt", "app/pages/account.vue"],
  ["react", "src/AccountPage.tsx"],
  ["sveltekit", "src/routes/account/+page.svelte"],
  ["tanstack-start", "src/components/AccountPanel.tsx"],
  ["vue", "src/AccountView.vue"],
] as const;

test("routes each stack to one local page and replays every file", async () => {
  const router = await readFile(path.join(directory, "SKILL.md"), "utf8");
  expect(router.split("\n").length).toBeLessThan(100);
  expect(skill.commands).toEqual([]);
  expect(skill.files.map(file => file.path)).toEqual(["src/account.ts", ...pages.map(([, file]) => file)]);
  expect((await readdir(path.join(directory, "references"))).sort()).toEqual(pages.map(([name]) => name + ".md"));
  for (const [name, file] of pages) {
    const ref = "references/" + name + ".md";
    expect(router.split("](" + ref + ")")).toHaveLength(2);
    const guide = await readFile(path.join(directory, ref), "utf8");
    expect(guide).toContain(`title="${file}"`);
    expect(guide).toMatch(/## Browser sign-in[\s\S]*## Protected API[\s\S]*401[\s\S]*403/);
  }
});

// Build just the documented components against their real renderers. Nuxt,
// Start and Kit route discovery stays with the application's build.
function entry(file: string, server: boolean) {
  const target = 'document.getElementById("root")';
  if (file.endsWith(".vue")) {
    return `import Account from "./${file}";
      import { createSSRApp } from "vue";` + (server
      ? 'import { renderToString } from "vue/server-renderer"; export const render = () => renderToString(createSSRApp(Account));'
      : `createSSRApp(Account).mount(${target});`);
  }
  if (file.endsWith(".svelte")) {
    return `import Account from "./${file}";` + (server
      ? 'import { render as ssr } from "svelte/server"; export const render = () => ssr(Account).body;'
      : `import { hydrate } from "svelte"; hydrate(Account, { target: ${target} });`);
  }
  const name = path.basename(file, ".tsx");
  return `import { ${name} as Account } from "./${file}";` + (server
    ? 'import { renderToString } from "react-dom/server"; export const render = () => renderToString(<Account />);'
    : `import { hydrateRoot } from "react-dom/client"; hydrateRoot(${target}, <Account />);`);
}

async function bundle(dir: string, file: string, server: boolean) {
  const outfile = path.join(dir, server ? "render.mjs" : "page.js");
  await build({
    stdin: { contents: entry(file, server), resolveDir: dir, loader: "tsx" },
    bundle: true, outfile, jsx: "automatic", platform: server ? "node" : "browser",
    packages: server ? "external" : "bundle", format: "esm",
    plugins: [{
      name: "account-pages",
      setup(builder) {
        builder.onLoad({ filter: /\.vue$/ }, async ({ path }) => {
          const { descriptor, errors } = parse(await readFile(path, "utf8"), { filename: path });
          if (errors.length) throw errors[0];
          const script = compileScript(descriptor, { id: "account", inlineTemplate: true, templateOptions: { ssr: server } });
          return { contents: script.content, loader: "ts" };
        });
        builder.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
          const result = compile(await readFile(path, "utf8"), { filename: path, generate: server ? "server" : "client" });
          return { contents: result.js.code, loader: "js" };
        });
      },
    }],
  });
  return outfile;
}

async function listen(app: Hono) {
  const server = serve({ hostname: "127.0.0.1", port: 0, fetch: app.fetch, overrideGlobalObjects: false });
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a loopback listener");
  return { origin: `http://127.0.0.1:${address.port}`, [Symbol.asyncDispose]: () => server[Symbol.asyncDispose]() };
}

test.each(pages)("%s signs in, reads a scoped report, handles denial and ends the session", async (_, file) => {
  await using project = await fixtureProject(root);
  await writeFileBlocks(project.path, skill.files);
  const bundlePath = await bundle(project.path, file, false);
  const script = await readFile(bundlePath, "utf8");
  const serverPath = await bundle(project.path, file, true);
  const { render } = await import(pathToFileURL(serverPath).href) as { render: () => string | Promise<string> };
  const [first, second] = await Promise.all([render(), render()]);
  expect(first).toContain("Checking session…");
  expect(second).toBe(first);

  const provider = new Hono();
  const app = new Hono();
  await using local = await listen(app);
  await using idp = await listen(provider);
  const issuer = idp.origin;
  const tenant = await createFakeTenant({ issuer });
  const redirectUri = local.origin + "/auth/callback";
  const clientId = "reports-app";
  const clientSecret = randomUUID();
  const audience = "reports-api";
  await tenant.addClient({ id: clientId, secret: clientSecret, redirectUris: [redirectUri], audience, accessTokenFormat: "jwt" });
  await tenant.addUser({ id: "reader", username: "reader", name: "Mira" });
  tenant.signInAs("reader");
  let boundRequest = false;
  provider.all("*", c => {
    if (c.req.path === "/api/oauth2/authorize") {
      boundRequest = c.req.query("redirect_uri") === redirectUri && c.req.query("code_challenge_method") === "S256"
        && Boolean(c.req.query("code_challenge")) && Boolean(c.req.query("state"));
    }
    return tenant.fetch(c.req.raw);
  });
  const tokenService = new JwksTokenReader<{ client: { id: string }; user: { id: string } }>({
    issuer, audience,
    getClient: claims => ({ id: String(claims.client_id) }),
    getUser: claims => claims.sub === "reader" ? { id: claims.sub } : undefined,
  });
  const resourceServer = new HonoResourceServer({ services: { tokenService } });
  const bff = new HonoBff({
    client: new DirectClient({ clientId, clientSecret, issuer, redirectUri }),
    scope: "openid profile", resourceServer,
    csrf: { headerValue: "1" },
    cookie: { name: "frontend_test", secure: false },
    sessionStore: new MemorySessionStore(), authRequestStorage: new MemoryAuthRequestStorageFactory(),
  });
  let hasAccess = true;
  const outcomes: string[] = [];
  app.use("*", async (c, next) => {
    await next();
    outcomes.push(`${c.req.method} ${c.req.path} ${c.res.status}`);
  });
  app.route("/auth", bff.routes());
  app.get("/account", async c => {
    c.header("Cache-Control", "private, no-store");
    return c.html(`<!doctype html><meta charset="utf-8"><div id="root">${await render()}</div><script type="module" src="/page.js"></script>`);
  });
  app.get("/page.js", c => c.body(script, 200, { "content-type": "text/javascript" }));
  // The fake issuer supports the profile scope. Access to this user's
  // individual report is checked separately after the resource guard.
  app.get("/api/report", bff.protect("profile"), c => {
    c.header("Cache-Control", "private, no-store");
    if (!hasAccess || resourceServer.getContext(c).user?.id !== "reader") return c.body(null, 403);
    return c.json({ title: "Orchard" });
  });

  await using browser = await chromium.launch();
  await using page = await browser.newPage({ baseURL: local.origin });
  await using visitor = await browser.newPage({ baseURL: local.origin });
  const errors: string[] = [];
  for (const tab of [page, visitor]) {
    tab.setDefaultTimeout(10_000);
    tab.on("pageerror", error => errors.push(error.name));
    await tab.route("**/*", route => [local.origin, issuer].includes(new URL(route.request().url()).origin)
      ? route.continue() : route.abort());
  }
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const status = (value: string) =>
    expect.poll(() => page.getByRole("status").allTextContents(), { timeout: 10_000 }).toEqual([value]);
  await page.goto("/account");
  await status("Signed out");
  await button("Sign in").click();
  await status("Mira — Orchard");
  expect(boundRequest).toBe(true);
  expect(page.url()).toBe(local.origin + "/account");
  expect(outcomes).toContain("GET /auth/callback 302");
  expect(outcomes).toContain("GET /api/report 200");

  await Promise.all([page.reload(), visitor.goto("/account")]);
  await status("Mira — Orchard");
  await visitor.getByText("Signed out", { exact: true }).waitFor();
  expect(await visitor.content()).not.toContain("Orchard");
  const session = await page.request.get("/auth/session", { headers: { "X-CSRF": "1" } });
  const state = await session.json();
  expect(Object.keys(state).sort()).toEqual(["isAuthenticated", "logoutUrl", "sessionExpiresIn", "user"]);
  expect(Object.keys(state.user).sort()).toEqual(["aud", "exp", "iat", "iss", "name", "preferred_username", "sub"]);
  const cookies = await page.context().cookies();
  expect(cookies.find(cookie => cookie.name === bff.cookieName)).toMatchObject({ httpOnly: true, sameSite: "Lax" });
  expect(await page.evaluate("localStorage.length + sessionStorage.length")).toBe(0);
  expect((await page.request.get("/auth/session")).status()).toBe(403);
  expect((await page.request.get("/api/report")).status()).toBe(403);
  expect((await page.request.post("/auth/logout")).status()).toBe(403);

  hasAccess = false;
  await page.reload();
  await status("Mira — Access denied");
  expect(await page.content()).not.toContain("Orchard");
  await page.route("**/api/report", route => route.fulfill({ status: 401 }), { times: 1 });
  await page.reload();
  await status("Session expired");
  expect(await button("Sign in").isVisible()).toBe(true);
  await page.route("**/auth/session", route => route.fulfill({ status: 503 }), { times: 1 });
  await page.reload();
  await status("Session unavailable");
  hasAccess = true;
  await button("Retry").click();
  await status("Mira — Orchard");
  await page.route("**/auth/logout", route => route.fulfill({ status: 503 }), { times: 1 });
  await button("Sign out").click();
  await status("Could not confirm sign-out");
  await button("Retry").click();
  await status("Mira — Orchard");
  await button("Sign out").click();
  await status("Signed out");
  expect(outcomes).toContain("POST /auth/logout 303");
  expect((await page.request.get("/api/report", { headers: { "X-CSRF": "1" } })).status()).toBe(401);
  await page.reload();
  await status("Signed out");
  expect(errors).toEqual([]);
}, 60_000);
