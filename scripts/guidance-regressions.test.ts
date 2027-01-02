import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";

async function guidance(file: string) {
  return readFile(new URL(`../skills/udibo-${file}.md`, import.meta.url), "utf8");
}

test("the ASP.NET Core policy uses a concrete ES256 reader with a service principal", async () => {
  const guide = await guidance("add-to-project/references/aspnet-core");
  const api = guide.split("## Protected API")[1]!;
  expect(api).toContain("new JwksTokenReader<Caller, Person>");
  expect(api).toContain("Algorithms = [SigningAlgorithm.ES256]");
  expect(api).toMatch(/GetClientAsync.*"client_id".*== serviceId &&\s*claims\.GetProperty\("sub"\).*== serviceId\s*\? new Caller\(serviceId\) : null/s);
  expect(api).toContain("AddUdiboOAuth2ResourceServer(new ResourceServer<Caller, Person>(reader))");
  expect(api).toMatch(/RequireScope\(Scope\.Parse\("posts:read"\)\).*builder\.Build\(\).*RequireAuthorization\("read"\)/s);
  expect(api).not.toMatch(/GetMethod\(|MakeGenericType\(|Activator\.CreateInstance|System\.Reflection/);
  expect(api).toMatch(/if \(!builder\.Environment\.IsDevelopment\(\)\) throw.*"http:\/\/127\.0\.0\.1:\d+".*AllowAutoRedirect = false/s);
});

test("Laravel can return both JSON refusals and the signed-in response from the same callback", async () => {
  const guide = await guidance("add-to-project/references/laravel");
  const browser = guide.split("## Browser sign-in")[1]!.split("## Protected API")[0]!;
  expect(browser).toContain("use Symfony\\Component\\HttpFoundation\\Response as HttpResponse;");
  expect(browser).not.toContain("use Illuminate\\Http\\Response as HttpResponse;");
  expect(browser).toMatch(/: HttpResponse \{[^}]*readSession\(.*if \(!\$state->isAuthenticated\)[^}]*new JsonResponse\([^}]*401/s);
  expect(browser).toMatch(/->all\('X-CSRF'\) !== \['1'\][^}]*new JsonResponse\(.*403/);
  expect(browser).toMatch(/return new \\Illuminate\\Http\\Response\(.*200/);
});

test.each(["auth0", "clerk", "oauth2-server"])("%s preserves second factor requirements before upload", async name => {
  const text = (await guidance(`migrate-from-${name}/SKILL`)).replace(/\s+/g, " ");
  const hosted = text.split("### Hosted path: connect a tenant")[1]!.split("### Your own authorization server")[0]!;
  expect(hosted).toContain('"hadSecondFactor": true');
  expect(hosted).toMatch(/prior second-factor use or unknown.*`false` only.*missing.*\*\*Not sure\*\*/);
  expect(hosted).toMatch(/old password.*original verified email.*confirm a new authenticator/);
  expect(hosted).toMatch(/mfa_required.*administrator.*independent/);
  expect(text).not.toContain("the destination's recovery or passwordless sign-in");
});

test("the OAuth2 server migration limits scope defaults to authorization requests", async () => {
  const text = (await guidance("migrate-from-oauth2-server/SKILL")).replace(/\s+/g, " ");
  expect(text).not.toContain("A request without `scope` gets the default scope");
  expect(text).toContain("Only an authorization request without `scope`");
  expect(text).toContain("At the token endpoint leave missing scope absent.");
});

const migrations = ["auth0", "oauth2-server"];

async function migration(name: string) {
  const text = (await guidance(`migrate-from-${name}/SKILL`)).replace(/\s+/g, " ");
  const [adoption, move] = text.split("## Phase B: agree a separate plan");
  const [plan, paths] = move!.split("### Hosted path: connect a tenant");
  const [hosted] = paths!.split("### Your own authorization server");
  const [, checks] = paths!.split("### Verify Phase B");
  return { adoption: adoption!, plan: plan!, hosted: hosted!, checks: checks! };
}

test.each(migrations)("%s checks prior removals before the first import, including absent and skipped IDs", async name => {
  const { plan, hosted } = await migration(name);
  expect(plan).toMatch(/Before the first import.*authoritative.*immutable.*ID/);
  expect(plan).toMatch(/blocked, removed or disabled[^.]*missing from the export[.,] deny all ways in on both sides\. Prevent re-registration/i);
  expect(plan).toMatch(/skipped, refused or omitted[^.]*existing account[^.]*disable it if affected\./);
  expect(plan).toContain("stop before enabling access");
  expect(hosted).toContain('User removals require `"disabled": true` without `disabledUntil`');
  if (name === "auth0") {
    expect(plan).toMatch(/upstream directory.*`blocked: false`.*membership alone, revoke that organization's access/);
    expect(hosted).toContain('owner must mark that record `blocked: true` before conversion');
    expect(hosted).toContain('output has no remote password marker for that user and includes `"disabled": true`');
  } else {
    expect(hosted).toContain("username and password hash with no account status. Never treat that file as a production export.");
    expect(hosted).toMatch(/username-only accounts.*Preserve blocked accounts with `"disabled": true`/);
  }
});

test.each(migrations)("%s reconciles late removals before the pilot, each switch and rollback", async name => {
  const { plan, checks } = await migration(name);
  expect(plan).toMatch(/Before the pilot, each switch and rollback, reconcile (all )?changes since export, including deletions/);
  expect(plan).toMatch(/Apply urgent revocations immediately on both sides[^.]*\. Keep access closed until the owner verifies/);
  expect(checks).toContain("blocked before export and an active pilot account removed after export");
  expect(checks).toMatch(/At cutover and after rollback, deny password, (silent, )?social and passwordless sign-in, recovery and re-registration\./);
});

test.each(migrations)("%s denies old sessions, refresh and still-valid access tokens on both issuers", async name => {
  const { adoption, plan, checks } = await migration(name);
  expect(adoption).toMatch(/\bdeny [^.]*the old session,[^.]*refresh[^.]*access token/i);
  expect(plan).toMatch(/At both issuers, block sign-in, end [^.]*sessions and revoke grants, pending codes, refresh token families and access tokens/);
  expect(plan).toMatch(/On every protected request, retain normal verification and check current [^.]*\. Fail closed on stale or missing state\./);
  expect(plan).toMatch(/JWT[^.]*\. Deny [^.]*immediately/);
  expect(checks).toContain("Reject the old session, refresh token and unexpired access token from both issuers.");
  if (name === "oauth2-server") {
    expect(adoption).toMatch(/backup.*reapply.*revocations.*before reopening/i);
    expect(plan).toContain("opaque tokens");
  }
});
