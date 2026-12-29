import { readFile } from "node:fs/promises";
import path from "node:path";
import { runInNewContext } from "node:vm";
import { expect, test } from "vitest";
import { readSkillDocument } from "../lib/fixture.ts";

const dir = path.resolve(import.meta.dirname, "../../skills/udibo-manage-identity");
const source = (name: string) => readFile(path.join(dir, "references", name + ".md"), "utf8");
async function example(name: string, symbol: string) {
  const body = (await source(name)).split("\x60\x60\x60js\n")[1]!.split("\x60\x60\x60")[0]!;
  return runInNewContext(body + "\n" + symbol, {}, {timeout: 1000});
}

test("a single approved public client or callback, with no credentials or permissions", async () => {
  const document = await readSkillDocument(dir);
  expect(document.commands).toEqual([]);
  expect(document.files).toEqual([]);
  const guide = await source("applications");
  const input = JSON.parse(guide.split("\x60\x60\x60json\n")[1]!.split("\x60\x60\x60")[0]!);
  const redirectUri = "https://reports.example/callback";
  expect(input).toEqual({
    createApplication: { name: "Reports pilot", redirectUri },
    addApplicationRedirectUris: { applicationId: "9499dcad-8933-461c-8833-fcdfc750a505", redirectUri },
  });
  expect(guide).toContain("overview does **not** list registered redirect");
  const sso = await source("sso");
  expect(sso).toMatch(/No\s+agent manages SSO/);
  expect(sso).toContain("OIDC only");
  expect(sso).toContain("SAML-only customer, stop the native setup");
  const router = await readFile(path.join(dir, "SKILL.md"), "utf8");
  expect(router).toMatch(/Never resubmit automatically/);
  expect(router).toMatch(/original connection, with identical inputs/);
  expect(router).toMatch(/leave the request pending/);
  expect(router).toMatch(/dashboard confirmation to\s+the signed-in person/);
});

test("the server guard checks role, selected workspace and stored owner independently", async () => {
  const guard = await example("organizations", "canBill");
  const north = {org_id: "north", org_roles: ["billing"]};
  expect(guard(north, "north", "north")).toBe(true);
  expect(guard(north, "north", "south")).toBe(false);
  expect(guard(north, "south", "south")).toBe(false);
  expect(guard({}, undefined, undefined)).toBe(false);
  for (const org_roles of [undefined, [], ["member"], ["owner"], "billing"]) {
    expect(guard({...north, org_roles}, "north", "north")).toBe(false);
  }
});

test("step-up requires verified recent evidence and distinguishes phishing resistance", async () => {
  const guide = await source("mfa");
  expect(guide).toContain("acr_values=urn:udibo:acr:phr");
  expect(guide).toContain("recentProof(evidence, now, true)");
  const recent = await example("mfa", "recentProof");
  const now = 1_800_000_000;
  for (const acr of ["urn:udibo:acr:phr", "urn:udibo:acr:mfa"]) {
    const proof = {acr, auth_time: now - 300};
    expect(recent(proof, now)).toBe(true);
    expect(recent(proof, now, true)).toBe(acr.endsWith(":phr"));
    for (const auth_time of [undefined, now - 301, now + 1, now - 0.5, String(now)]) {
      expect(recent({acr, auth_time}, now)).toBe(false);
    }
  }
  for (const acr of [undefined, "urn:udibo:acr:pwd", "mfa"]) {
    expect(recent({acr, auth_time: now}, now)).toBe(false);
  }
});
