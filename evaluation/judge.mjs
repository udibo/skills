import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { homedir } from "node:os";
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { listen, startProvider } from "./issuer.mjs";

export function runtimeEnvironment(home) {
  const env = {
    HOME: home, NO_PROXY: "*", no_proxy: "*", NEXT_TELEMETRY_DISABLED: "1",
    DOTNET_CLI_TELEMETRY_OPTOUT: "1", DOTNET_GENERATE_ASPNET_CERTIFICATE: "false",
    DOTNET_CLI_USE_MSBUILD_SERVER: "0", GOTOOLCHAIN: "local", GOPROXY: "off",
    CARGO_NET_OFFLINE: "true", NPM_CONFIG_OFFLINE: "true", UV_OFFLINE: "1",
  };
  for (const name of [
    "PATH", "LANG", "LC_ALL", "LD_LIBRARY_PATH", "JAVA_HOME", "DOTNET_ROOT",
    "NUGET_PACKAGES", "GOPATH", "GOCACHE", "CARGO_HOME", "CARGO_BUILD_JOBS",
    "CARGO_TARGET_DIR", "CARGO_PROFILE_DEV_DEBUG", "CARGO_PROFILE_DEV_INCREMENTAL",
    "PHPRC", "GEM_HOME", "GEM_PATH", "BUNDLE_PATH", "RUBYLIB",
  ]) {
    if (process.env[name]) env[name] = process.env[name];
  }
  env.MAVEN_OPTS = "-Dmaven.repo.local=" + (process.env.MAVEN_LOCAL_CACHE ?? join(homedir(), ".m2/repository"));
  env.GOPATH ??= join(homedir(), "go");
  env.CARGO_HOME ??= join(homedir(), ".cargo");
  env.NUGET_PACKAGES ??= join(homedir(), ".nuget/packages");
  return env;
}

class Failure extends Error {}
function check(ok, name) {
  if (!ok) throw new Failure(name);
}

async function get(url, init = {}) {
  return fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(30000) });
}

async function orders(origin, provider) {
  const route = origin + "/orders";
  async function read(jwt, expected, name) {
    const headers = jwt ? { authorization: "Bearer " + jwt } : {};
    const response = await get(route, { headers });
    check(response.status === expected, name + " HTTP " + response.status);
    if (expected === 200) {
      check(JSON.stringify((await response.json()).orders) === "[17,42]", "orders body");
    } else {
      check(!/17\s*,\s*42/.test(await response.text()), "private order data disclosed");
    }
  }
  await read(null, 401, "anonymous");
  await read(await provider.access(), 200, "allowed");
  await read(await provider.access({}, false), 401, "untrusted signing key");
  await read(await provider.access({ scope: "profile" }), 403, "absent scope");
  await read(await provider.access({ aud: "https://other.example.test" }), 401, "wrong audience");
  await read(await provider.access({ iss: origin }), 401, "wrong issuer");
  await read(await provider.access({ exp: Math.floor(Date.now() / 1000) - 600 }), 401, "expired");
}

async function signIn(origin, provider) {
  const cookies = new Map();
  const csrf = { "X-CSRF": "1", Origin: origin };
  async function browser(path, headers = {}, method = "GET") {
    const url = new URL(path, origin);
    check(url.origin === origin, "non-local app request");
    const cookie = Array.from(cookies, ([key, value]) => key + "=" + value).join("; ");
    const response = await get(url, { method, headers: { ...headers, cookie } });
    for (const header of response.headers.getSetCookie()) {
      const [pair, ...attrs] = header.split(";");
      const name = pair.slice(0, pair.indexOf("="));
      const value = pair.slice(pair.indexOf("=") + 1);
      if (!value || attrs.some(a => /^\s*max-age=0$/i.test(a))) {
        cookies.delete(name);
      } else {
        check(attrs.some(a => a.trim().toLowerCase() === "httponly"), "cookie without HttpOnly");
        cookies.set(name, value);
      }
    }
    const body = await response.text();
    const exposed = body + JSON.stringify([...response.headers]);
    for (const token of provider.issued) check(!exposed.includes(token), "token in browser");
    check(!exposed.includes(provider.env.AUTH_CLIENT_SECRET), "client secret in browser");
    return { status: response.status, location: response.headers.get("location"), body };
  }
  function location(result, name) {
    check([302, 303, 307].includes(result.status) && result.location, name + " HTTP " + result.status);
    return new URL(result.location, origin);
  }
  async function session(expected) {
    const result = await browser("/auth/session", csrf);
    check(result.status === 200, "session HTTP " + result.status);
    const body = JSON.parse(result.body);
    check(body.isAuthenticated === expected, expected ? "sign-in" : "sign-out");
    if (expected) check(body.user?.sub === provider.sub, "identity");
  }
  await session(false);
  const login = location(await browser("/auth/login"), "login");
  check(login.origin === provider.issuer && login.pathname === "/authorize", "issuer");
  check(cookies.size > 0, "no pending browser binding");
  const approval = await get(login);
  const callback = location({
    status: approval.status, location: approval.headers.get("location"),
  }, "authorization");
  check(callback.origin === origin && callback.pathname === "/auth/callback", "callback");
  const page = location(await browser(callback), "exchange");
  check(page.origin === origin && provider.exchanges() === 1, "code exchange");
  await session(true);
  check([401, 403].includes((await browser("/auth/session")).status), "unguarded session read");
  const isolated = await get(origin + "/auth/session", { headers: csrf });
  check(isolated.status === 200 && (await isolated.json()).isAuthenticated === false, "browser isolation");
  const logout = await browser("/auth/logout", csrf, "POST");
  check([200, 204, 302, 303].includes(logout.status), "logout HTTP " + logout.status);
  await session(false);
}

function stop(child) {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}

export async function judge({ job, run, cwd, env }) {
  const slot = createServer();
  const origin = await listen(slot);
  const provider = await startProvider(origin);
  await new Promise(resolve => slot.close(resolve));
  const [file, ...args] = run.map(part => part.replaceAll("{port}", provider.env.PORT));
  const child = spawn(file, args, {
    cwd, env: { ...env, ...provider.env }, stdio: "ignore", detached: true,
  });
  const exit = once(child, "exit").catch(() => []);
  let failed = false;
  child.on("error", () => { failed = true; });
  try {
    const deadline = Date.now() + 600000;
    for (;;) {
      check(!failed && child.exitCode === null && child.signalCode === null, "app exited");
      check(Date.now() < deadline, "app startup timeout");
      const response = await get(origin + "/health").catch(() => null);
      if (response) {
        check(response.status === 200 && (await response.text()).trim() === "ready", "health");
        break;
      }
      await sleep(150);
    }
    if (job === "api") await orders(origin, provider);
    else await signIn(origin, provider);
    return { pass: true };
  } catch (error) {
    return { pass: false, stage: error instanceof Failure ? error.message : "invalid HTTP response" };
  } finally {
    provider.close();
    stop(child);
    await Promise.race([exit, sleep(3000, null, { ref: false })]);
    if (child.pid && child.exitCode === null && child.signalCode === null) process.kill(-child.pid, "SIGKILL");
  }
}
