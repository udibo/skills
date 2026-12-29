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
