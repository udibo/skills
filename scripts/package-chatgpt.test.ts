import { readFile } from "node:fs/promises";

import { Ajv2020 } from "ajv/dist/2020.js";
import { unzipSync } from "fflate";
import { expect, test } from "vitest";

import { repositorySources } from "./build.ts";
import { parseFrontmatter } from "./lib/frontmatter.ts";
import { PLUGIN_DIR, renderOutputs } from "./lib/outputs.ts";
import { collectSources } from "./lib/sources.ts";
import { chatGptBundle } from "./package-chatgpt.ts";

test.each(["plugin", "mcp"])("portable %s manifest satisfies the published 1.0.0 schema", async (name) => {
  const schema = JSON.parse(await readFile(`schemas/${name}.schema.json`, "utf8"));
  const manifest = JSON.parse(await readFile(`plugins/udibo/${name}.json`, "utf8"));
  const validate = new Ajv2020({ strict: true, allErrors: true }).compile(schema);
  expect(validate(manifest), JSON.stringify(validate.errors)).toBe(true);
});

test.each(["docs", "identity"] as const)("the %s download contains only neutral instructions and the selected server", async connection => {
  const zip = await chatGptBundle(process.cwd(), connection);
  const suffix = connection === "identity" ? "-identity" : "";
  expect(zip.equals(await readFile("packaging/udibo-chatgpt" + suffix + ".zip"))).toBe(true);
  const files = unzipSync(zip);
  const text = (name: string): string => Buffer.from(files[name]!).toString();
  const manifest = JSON.parse(text(".codex-plugin/plugin.json"));
  expect(manifest).toMatchObject({ name: "udibo", version: "0.3.0", skills: "./skills/", mcpServers: "./.mcp.json" });
  const cases = manifest.extensions["com.openai"].review.test_cases;
  expect(cases.positive).toHaveLength(5);
  expect(cases.negative).toHaveLength(3);
  const mcp = JSON.parse(text(".mcp.json"));
  expect(text("README.md")).not.toContain("{{connection}}");
  if (connection === "identity") {
    expect(mcp).toEqual({
      mcpServers: { "udibo-docs": {
        url: "https://mcp.udibo.com/identity",
        extensions: { "com.openai": { auth: {
          type: "oauth", client: { mode: "cimd" },
          authorizationUrl: "https://www.udibo.com/api/oauth2/authorize",
          tokenUrl: "https://www.udibo.com/api/oauth2/token",
          resource: "https://mcp.udibo.com/identity",
          defaultScopes: [], baseScopes: ["identity:applications:read"], oidcEnabled: false,
        } } },
      } },
    });
    expect(text("README.md")).toContain("Sign in with OAuth");
    expect(JSON.stringify(cases)).toContain("getApplicationOverview");
    const allowed = ["listApplications", "getApplication", "getApplicationOverview", "listApplicationSecrets", "listProtectedResources", "getProtectedResource"];
    for (const entry of cases.positive) {
      for (const tool of entry.tools_triggered.split(", ")) expect(allowed).toContain(tool);
    }
    expect(text("README.md")).toContain("credential IDs and lifecycle dates");
    expect(manifest.interface.capabilities).toEqual(["Check sign-in endpoints", "Check application and API configuration"]);
  } else {
    expect(mcp).toEqual({
      mcpServers: { "udibo-docs": { url: "https://mcp.udibo.com/docs", extensions: { "com.openai": { auth: { type: "none" } } } } },
    });
    expect(manifest.interface.capabilities).toEqual(["Search public docs", "Read public docs"]);
    for (const entry of cases.positive) {
      for (const tool of entry.tools_triggered.split(", ")) expect(["search", "fetch"]).toContain(tool);
    }
  }
  const expected = [".codex-plugin/plugin.json", ".mcp.json", "assets/icon.png", "LICENSE", "README.md"];
  const { skills } = await collectSources({ ...repositorySources(process.cwd()), channel: "no-recommendation" });
  expect(skills).toHaveLength(15);
  expect(skills.flatMap(skill => skill.files)).toHaveLength(50);
  for (const [path, bytes] of await renderOutputs(skills)) {
    if (!path.startsWith(PLUGIN_DIR + "/skills/")) continue;
    const name = path.slice(PLUGIN_DIR.length + 1);
    expected.push(name);
    expect(text(name)).not.toContain("Udibo's recommendation");
    if (name.endsWith("/SKILL.md")) {
      const { body, data } = parseFrontmatter(bytes.toString());
      delete data["metadata"];
      expect(parseFrontmatter(text(name))).toMatchObject({ body, data });
      expect(parseFrontmatter(text(name)).data).not.toHaveProperty("metadata");
    } else expect(text(name)).toBe(bytes.toString());
  }
  expect(Object.keys(files).sort()).toEqual(expected.sort());
});
