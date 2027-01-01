import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "vitest";
import { readSkillDocument } from "../lib/fixture.ts";

const dir = path.resolve(import.meta.dirname, "../../skills/udibo-migrate-from-provider");
async function samples(name: string) {
  const guide = await readFile(path.join(dir, "references", name + ".md"), "utf8");
  return guide.split("\x60\x60\x60json\n").slice(1).map(block => JSON.parse(block.split("\x60\x60\x60")[0]!));
}

test("a private rehearsal preserves the first sign-in hold and separate approval", async () => {
  const document = await readSkillDocument(dir);
  expect(document.commands).toEqual([]);
  expect(document.files.map(file => file.path)).toEqual([
    "identity-move/roles.json", "identity-move/export-organizations.mjs", "identity-move/export-organizations.sql", "identity-move/move-organizations.mjs",
  ]);
  const text = (await readFile(path.join(dir, "SKILL.md"), "utf8")).replace(/\s+/g, " ");
  expect(text).toContain("hadSecondFactor: true");
  expect(text).toContain("old password, a code at the original verified, unchanged address and enrollment and confirmation of a new authenticator");
  expect(text).toContain("independent administrator verification before switching");
  expect(text).toContain("separate approval");
  expect(text).toContain("Stopping a running import leaves committed batches in place");
});

test("Firebase's direct JSON path counts omitted users separately and keeps the block", async () => {
  const [{ users }] = await samples("firebase");
  const included = users.filter((row: {email?: string}) => row.email);
  expect(users.length - included.length).toBe(1);
  expect(included).toEqual([{localId: "fb-17", email: "pilot@example.com", emailVerified: true, disabled: true}]);
});

test("a Cognito username is distinct from sub, and the string false is unverified", async () => {
  const [row, preview] = await samples("cognito");
  const fields = Object.fromEntries(row.Attributes.map(({Name, Value}: {Name:string, Value:string}) => [Name, Value]));
  expect(row.Username).not.toBe(fields.sub);
  expect(fields.email_verified).toBe("false");
  expect(preview).toEqual({
    sourceSubject: fields.sub, username: row.Username, remotePassword: {subject: fields.sub, login: row.Username},
    metadata: {cognito: {sub: fields.sub, username: row.Username, groups: ["staff"]}},
    email: fields.email, emailVerified: fields.email_verified === "true",
    disabled: row.Enabled === false, hadSecondFactor: true,
  });
});

test("a Supabase row without enrollment data keeps the ban, unknown MFA and unverified address", async () => {
  const [row, preview] = await samples("supabase");
  expect(row.email_confirmed_at).toBeNull();
  expect(Date.parse(row.banned_until)).toBeGreaterThan(Date.UTC(2026, 11, 31));
  expect(preview).toEqual({
    sourceSubject: row.id, metadata: {oldIssuer: "https://project.example/auth/v1", oldSubject: row.id},
    email: row.email, emailVerified: false, disabled: true, disabledUntil: row.banned_until, hadSecondFactor: true,
  });
});

test("the Supabase reference sends the owner to the import guide's query and never takes the credentials", async () => {
  const text = (await readFile(path.join(dir, "references/supabase.md"), "utf8")).replace(/\s+/g, " ");
  expect(text).toContain("https://www.udibo.com/docs/identity/user-import#supabase-exports");
  expect(text).toContain("Never ask for the connection string, its password or the file.");
  expect(text).toContain("Otherwise use `no`.");
  expect(text).toContain("That review does not apply a ban that has an end date");
  expect(text).toMatch(/Use `yes` only if \*\*Confirm email\*\* was on for as long as the project has had users/);
});

test("a Better Auth table without a two-factor column leaves the answer out, and keeps the ban", async () => {
  const [{ user, account }, preview] = await samples("better-auth");
  expect(user).not.toHaveProperty("twoFactorEnabled");
  expect(preview).toEqual({
    sourceSubject: user.id, email: user.email, emailVerified: false,
    disabled: user.banned, disabledUntil: user.banExpires,
    identities: [{provider: account[0].providerId, subject: account[0].accountId}],
    metadata: {betterAuth: {id: user.id, role: user.role}},
  });
});

test("a WorkOS user keeps both IDs, the unverified address and the prior factor", async () => {
  const [user, preview] = await samples("workos");
  expect(preview).toEqual({
    sourceSubject: user.id, email: user.email, emailVerified: user.email_verified, firstName: user.first_name,
    hadSecondFactor: true, identities: [{provider: "github", subject: "4401"}],
    metadata: {workos: {id: user.id, externalId: user.external_id}},
  });
});

test.each(["better-auth", "cognito", "workos"])("the %s reference sends the owner to the import guide and never takes a secret", async name => {
  const text = (await readFile(path.join(dir, `references/${name}.md`), "utf8")).replace(/\s+/g, " ");
  expect(text).toContain(`https://www.udibo.com/docs/identity/user-import#${name}-exports`);
  expect(text).toMatch(/Never ask for (the connection string, its password or the file|the key, either file or a hash|AWS credentials, a password or the file)\./);
});
