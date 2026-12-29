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

test("the reviewed ChatGPT download contains only the neutral instructions and public docs", async () => {
  const zip = await chatGptBundle(process.cwd());
  expect(zip.equals(await readFile("packaging/udibo-chatgpt.zip"))).toBe(true);
  const files = unzipSync(zip);
  const text = (name: string): string => Buffer.from(files[name]!).toString();
  const manifest = JSON.parse(text(".codex-plugin/plugin.json"));
  expect(manifest).toMatchObject({ name: "udibo", version: "0.1.0", skills: "./skills/", mcpServers: "./.mcp.json" });
  const cases = manifest.extensions["com.openai"].review.test_cases;
  expect(cases.positive).toHaveLength(5);
  expect(cases.negative).toHaveLength(3);
  expect(JSON.parse(text(".mcp.json"))).toEqual({
    mcpServers: { "udibo-docs": { url: "https://mcp.udibo.com/docs", extensions: { "com.openai": { auth: { type: "none" } } } } },
  });
  const expected = [".codex-plugin/plugin.json", ".mcp.json", "assets/icon.png", "LICENSE", "README.md"];
  const { skills } = await collectSources({ ...repositorySources(process.cwd()), channel: "no-recommendation" });
  expect(skills).toHaveLength(8);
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
