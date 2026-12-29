import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { createFakeTenant } from "@udibo/oauth2/testing";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, expect, test, vi } from "vitest";

import { fixtureProject, readSkillDocument, writeFileBlocks } from "../lib/fixture.ts";

const root = path.resolve(import.meta.dirname, "../..");
const dir = path.join(root, "skills/udibo-connect-mobile");
const guide = await readSkillDocument(dir);
const issuer = "https://login.example";
const callback = "com.example.reports://callback";
const app = "https://reports.example/mobile";
type Body = Record<string, string>;
type Start = { proof: string; url: string };
type Session = { login(): Promise<void>; logout(): Promise<void>; cancel(): void; me(): Promise<Body> };
type Browser = (url: string, callback: string, signal: AbortSignal) => Promise<string>;
type Post = (path: string, body: Body, signal?: AbortSignal) => Promise<Body>;
type API = {
  start(): Promise<Start>;
  finish(input: { proof: string; link: string }): Promise<{ session: string }>;
  me(input: { session: string }): Promise<Body>;
  logout(input: { session: string }): Promise<{ signedOut: true }>;
};

function cache() {
  const entries = new Map<string, { value: Body; expires: number }>();
  let now = 0;
  return {
    entries,
    advance(seconds: number) { now += seconds; },
    put(key: string, value: Body, seconds: number) {
      if (entries.has(key)) throw new Error("Duplicate");
      entries.set(key, { value, expires: now + seconds });
    },
    get(key: string) {
      const entry = entries.get(key);
      return entry && entry.expires > now ? entry.value : undefined;
    },
    take(key: string) {
      const entry = this.get(key);
      entries.delete(key);
      return entry;
    },
  };
}

// Replace only OS link delivery, the system browser UI and native HTTP.
// The server, session and adapter modules below are the literal guide files.
async function setup(project: string) {
  await writeFileBlocks(project, guide.files);
  const modules = {
    "react-native": "export const Linking = globalThis.mobileTest.linking;",
    "expo-web-browser": "export const openAuthSessionAsync = globalThis.mobileTest.open;",
    "expo": "export const fetch = globalThis.mobileTest.fetch;",
  };
  for (const [name, contents] of Object.entries(modules)) {
    const base = "node_modules/" + name;
    const exports = { [name === "expo" ? "./fetch" : "."]: "./index.js" };
    await writeFileBlocks(project, [
      { path: base + "/package.json", contents: JSON.stringify({ name, type: "module", exports }), line: 1 },
      { path: base + "/index.js", contents, line: 1 },
    ]);
  }
  const tenant = await createFakeTenant({ issuer });
  await tenant.addClient({ id: "reports", redirectUris: [callback] });
  await tenant.addUser({ id: "reader", username: "reader" });
  tenant.signInAs("reader");
  const attempts = cache(), sessions = cache();
  const exchanges: URLSearchParams[] = [];
  const wire = {
    async send(request: Request) { return await tenant.fetch(request); },
  };
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    expect(request.redirect).toBe("error");
    if (request.url === issuer + "/api/oauth2/token") {
      expect(request.method).toBe("POST");
      exchanges.push(new URLSearchParams(await request.clone().text()));
    } else expect(request.url).toBe(issuer + "/api/oauth2/jwks");
    return wire.send(request);
  });
  const load = (file: string) => import(pathToFileURL(path.join(project, file)).href);
  const api: API = (await load("server/mobile.mjs")).mobileApi({ attempts, sessions });
  const authorize = async (url: string) => {
    const { origin, pathname, searchParams } = new URL(url);
    expect(origin + pathname).toBe(issuer + "/api/oauth2/authorize");
    expect(searchParams.get("code_challenge_method")).toBe("S256");
    expect(searchParams.get("scope")).toBe("openid");
    expect(searchParams.get("redirect_uri")).toBe(callback);
    for (const key of ["code_challenge", "state", "nonce"]) expect(searchParams.get(key)).toMatch(/^[\w-]{43}$/);
    const response = await tenant.fetch(new Request(url));
    expect(response.status).toBe(302);
    const link = response.headers.get("location")!;
    expect(link.startsWith(callback + "?")).toBe(true);
    return link;
  };
  const local = async (route: string, body: Body) => {
    if (route === "/start") return api.start();
    if (route === "/finish") return api.finish({ proof: body.proof!, link: body.link! });
    if (route === "/me") return api.me({ session: body.session! });
    if (route === "/logout") return api.logout({ session: body.session! });
    throw new Error("Unexpected route");
  };
  const controls = { failure: 0, cancelled: false, staleLink: false };
  const listeners = new Set<(event: { url: string }) => void>();
  vi.stubGlobal("mobileTest", {
    linking: {
      addEventListener(name: string, listener: (event: { url: string }) => void) {
        expect(name).toBe("url");
        listeners.add(listener);
        return { remove: () => listeners.delete(listener) };
      },
      async openURL(url: string) {
        for (const listener of listeners) listener({ url: "com.example.reports://other?code=ignore" });
        const link = await authorize(url);
        for (const listener of listeners) listener({ url: link });
      },
    },
    async open(url: string, redirect: string) {
      expect(redirect).toBe(callback);
      if (controls.cancelled) return { type: "cancel" };
      const link = await authorize(url);
      return { type: "success", url: controls.staleLink ? link.replace(callback, callback + ".other") : link };
    },
    async fetch(url: string, init: RequestInit) {
      expect(url.startsWith(app + "/")).toBe(true);
      expect(init).toMatchObject({ method: "POST", redirect: "error", credentials: "omit" });
      const route = url.slice(app.length);
      if (route === "/me" && controls.failure) return Response.json({}, {status: controls.failure});
      return Response.json(await local(route, JSON.parse(String(init.body))));
    },
  });
  const { openNative } = await load("src/native-browser.js");
  const { openExpo, postMobile } = await load("src/expo-browser.js");
  const { createMobileSession } = await load("src/mobile-session.js");
  const connect = (open: Browser = openExpo, post: Post = postMobile): Session => createMobileSession(open, post);
  return { api, attempts, sessions, exchanges, authorize, connect, openNative, openExpo, postMobile, listeners, controls, wire };
}

afterEach(() => vi.unstubAllGlobals());

test("replays exactly the four source files on the approved dependency versions", async () => {
  expect(guide.commands).toEqual([]);
  expect(guide.files.map(file => file.path)).toEqual(["src/expo-browser.js", "src/native-browser.js", "server/mobile.mjs", "src/mobile-session.js"]);
  const { devDependencies } = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
  for (const target of ["@udibo/oauth2", "jose"]) {
    expect(guide.targets).toContainEqual({ target, range: devDependencies[target] });
  }
});

test.each(["expo", "native"])("%s signs in through a public client, checks the session and revokes it", async platform => {
  await using project = await fixtureProject(root);
  const f = await setup(project.path);
  const login = () => f.connect(platform === "expo" ? f.openExpo : f.openNative);
  const one = login(), two = login();
  await one.login();
  expect(await one.me()).toEqual({ issuer, subject: "reader" });
  expect(f.exchanges).toHaveLength(1);
  const exchange = f.exchanges[0]!;
  expect([...exchange.keys()].sort()).toEqual(["client_id", "code", "code_verifier", "grant_type", "redirect_uri"]);
  expect(exchange.get("code_verifier")).toMatch(/^[\w-]{43}$/);
  expect(exchange.get("redirect_uri")).toBe(callback);
  expect(f.listeners.size).toBe(0);
  await expect(two.me()).rejects.toThrow("Sign in first");
  await two.login();
  expect(f.sessions.entries.size).toBe(2);
  await one.logout();
  await expect(one.me()).rejects.toThrow("Sign in first");
  expect(f.sessions.entries.size).toBe(1);
  expect(await two.me()).toEqual({ issuer, subject: "reader" });
});

test("duplicate, abandoned, changed, error and cross-attempt returns never reach the token endpoint", async () => {
  await using project = await fixtureProject(root);
  const f = await setup(project.path);
  const original = await f.api.start();
  const source = await f.authorize(original.url);
  const other = await f.api.start();
  await expect(f.api.finish({ proof: other.proof, link: source })).rejects.toThrow("Refused");
  for (const mutation of [
    (link: string) => link.replace("://", ":/"),
    (link: string) => link.replace("callback?", "callback.evil?"),
    (link: string) => link + "#state=x",
    (link: string) => link + "&error=access_denied",
    (link: string) => link + "&access_token=x",
    (link: string) => link + "&iss=" + encodeURIComponent(issuer),
    (link: string) => link + "&%73tate=x",
    (link: string) => link + "&code=x",
    (link: string) => link.replace("iss=", "iss=other"),
    (link: string) => link.replace("state=", "state=other"),
    (link: string) => link.replace(/code=[^&]+/, "code="),
    (link: string) => link.replace(/code=[^&]+/, "code=%20"),
  ]) {
    const { proof, url } = await f.api.start();
    const link = await f.authorize(url);
    await expect(f.api.finish({ proof, link: mutation(link) })).rejects.toThrow("Refused");
    await expect(f.api.finish({ proof, link })).rejects.toThrow("Refused");
  }
  f.attempts.advance(120);
  await expect(f.api.finish({ proof: original.proof, link: source })).rejects.toThrow("Refused");
  expect(f.exchanges).toHaveLength(0);
  expect(f.sessions.entries.size).toBe(0);
});

test("two concurrent finishes spend one proof once and expired sessions lose access", async () => {
  await using project = await fixtureProject(root);
  const f = await setup(project.path);
  const { url, proof } = await f.api.start();
  const link = await f.authorize(url);
  const results = await Promise.allSettled([f.api.finish({ proof, link }), f.api.finish({ proof, link })]);
  expect(results.filter(item => item.status === "rejected")).toHaveLength(1);
  const accepted = results.find(item => item.status === "fulfilled")!;
  expect(f.exchanges).toHaveLength(1);
  expect(await f.api.me(accepted.value)).toEqual({ issuer, subject: "reader" });
  f.sessions.advance(600);
  await expect(f.api.me(accepted.value)).rejects.toThrow("Refused");
});

test("a cancelled browser and prefix match fail closed, only confirmed expiry clears the session", async () => {
  await using project = await fixtureProject(root);
  const f = await setup(project.path);
  const client = f.connect();
  f.controls.cancelled = true;
  await expect(client.login()).rejects.toThrow("Sign-in incomplete");
  f.controls.cancelled = false;
  f.controls.staleLink = true;
  await expect(client.login()).rejects.toThrow("Sign-in incomplete");
  f.controls.staleLink = false;
  expect(f.exchanges).toHaveLength(0);
  await client.login();
  for (const failure of [403, 503]) {
    f.controls.failure = failure;
    await expect(client.me()).rejects.toMatchObject({ status: failure });
    await expect(client.login()).rejects.toThrow("Already active");
  }
  f.controls.failure = 401;
  await expect(client.me()).rejects.toMatchObject({ status: 401 });
  f.controls.failure = 0;
  await client.login();
  expect(await client.me()).toEqual({ issuer, subject: "reader" });
});

test("explicit teardown removes the native listener and rejects a late browser result", async () => {
  await using project = await fixtureProject(root);
  const f = await setup(project.path);
  const native = f.connect(f.openNative);
  const started = native.login();
  await expect(native.login()).rejects.toThrow("Already active");
  native.cancel();
  await expect(started).rejects.toThrow("Sign-in incomplete");
  const wait = Promise.withResolvers<string>();
  const ready = Promise.withResolvers<void>();
  const late = f.connect(async url => {
    const link = await f.authorize(url);
    ready.resolve();
    await wait.promise;
    return link;
  });
  const attempt = late.login();
  await ready.promise;
  late.cancel();
  wait.resolve("");
  await expect(attempt).rejects.toThrow("Sign-in incomplete");
  expect(f.listeners.size).toBe(0);
  expect(f.exchanges).toHaveLength(0);
});

test("ID token verification rejects incorrect claims or a different signing key before starting a session", async () => {
  await using project = await fixtureProject(root);
  const f = await setup(project.path);
  const trusted = await generateKeyPair("ES256");
  const other = await generateKeyPair("ES256");
  const now = Math.floor(Date.now() / 1000);
  for (const change of [
    { iss: issuer + "/" }, { aud: "other" }, { aud: ["reports", "other"] }, { azp: "other" },
    { sub: "" }, { nonce: "wrong" }, { iat: now - 300 }, { exp: now - 1 }, { key: "other" }, {},
  ]) {
    const { proof, url } = await f.api.start();
    const link = await f.authorize(url);
    const nonce = new URL(url).searchParams.get("nonce")!;
    f.wire.send = async request => {
      if (request.method === "GET") return Response.json({ keys: [await exportJWK(trusted.publicKey)] });
      const token = await new SignJWT({ iss: issuer, aud: "reports", sub: "reader", nonce, iat: now, exp: now + 60, ...change })
        .setProtectedHeader({ alg: "ES256" }).sign("key" in change ? other.privateKey : trusted.privateKey);
      return Response.json({ id_token: token });
    };
    const result = f.api.finish({ proof, link });
    if (Object.keys(change).length > 0) await expect(result).rejects.toThrow();
    else expect(await result).toMatchObject({ session: expect.any(String) });
  }
  expect(f.sessions.entries.size).toBe(1);
});
