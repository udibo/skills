import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, expect, test } from "vitest";
import { fixtureProject, readSkillDocument, stopAllProcesses } from "../lib/fixture.ts";
import { parseBanner, startProvider } from "../lib/oidc-fixture.ts";

const root = path.resolve(import.meta.dirname, "../..");
const dir = path.join(root, "skills/udibo-fix-sign-in");
const document = await readSkillDocument(dir);
const rows = (await readFile(path.join(dir, "SKILL.md"), "utf8")).split("\n").filter(row => row.startsWith("|"));
afterEach(stopAllProcesses);

const cases: [number[], string, string][] = [
  [[1, 6, 11, 16, 21, 26, 31], "redirect_uri mismatch", "scheme, host, port, case, path prefix, trailing slash and query"],
  [[2, 24, 34], "Correlation failed", "restore cookie forwarding"],
  [[3], "no matching decryption secret", "same stable AUTH_SECRET"],
  [[4, 13, 23, 29], "invalid_scope", "space-separated names with scopes_supported"],
  [[5], "invalid_client before login", "same application and environment"],
  [[7, 12, 22, 27, 32], "Token endpoint 401", "expiry and deployment on every backend"],
  [[8, 17, 28, 33], "code_verifier verification failed", "original verifier exactly once"],
  [[9], "code already used", "Claim the callback once"],
  [[10, 39], "invalid_grant at refresh", "end the failed session and sign in again"],
  [[14, 25, 35], "Wrong sign-out return", "separate post-logout registration"],
  [[15, 30], "Account creation is closed", "invitation"],
  [[18], "issuer URL provided to client", "including a final slash"],
  [[19], "token is expired", "trusted UTC"],
  [[20, 40], "UserInfo 403", "Include openid"],
  [[36], "email_verified=false", "email verification"],
  [[37], "organization is not available", "existing membership"],
  [[38], "invalid_target", "exact resource URL"],
];

test("the 40 synthetic sign-in replay cases have a stage-specific repair", () => {
  expect(document.commands).toEqual([]);
  expect(document.files).toEqual([]);
  expect(cases.flatMap(([ids]) => ids).sort((a,b) => a-b)).toEqual(Array.from({length:40}, (_,i) => i+1));
  for (const [, symptom, repair] of cases) {
    expect(rows.filter(row => row.split("|")[1]?.includes(symptom))).toEqual([expect.stringContaining(repair)]);
  }
});

test("correcting only the registered callback gets the local authorization form and leaves the mismatch refused", async () => {
  await using project = await fixtureProject(root);
  await using issuer = await startProvider(project.path, ["idp", "dev", "--port", "0"]);
  const banner = parseBanner(issuer.stdout());
  const client = banner.clients.find(c => c.redirectUris.length)!;
  const callback = client.redirectUris[0]!;
  const metadata = await (await fetch(banner.issuer + "/.well-known/openid-configuration")).json() as { authorization_endpoint: string };
  const url = new URL(metadata.authorization_endpoint);
  expect(url.origin).toBe(banner.issuer);
  async function start(redirect: string): Promise<Response> {
    url.search = new URLSearchParams({
      response_type: "code", client_id: client.id, scope: "openid", redirect_uri: redirect,
      code_challenge_method: "S256", code_challenge: "A".repeat(43), state: crypto.randomUUID(), nonce: crypto.randomUUID(),
    }).toString();
    return fetch(url, { redirect: "manual" });
  }
  for (const redirect of [callback + "/", callback, callback + "/"]) {
    const response = await start(redirect);
    expect(response.status).toBe(redirect === callback ? 200 : 400);
    expect((await response.text()).includes('id="sign-in-form"')).toBe(redirect === callback);
  }
});
