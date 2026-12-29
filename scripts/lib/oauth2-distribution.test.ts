import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "vitest";

import { shellCommands } from "./fixture.ts";
import { parseFrontmatter } from "./frontmatter.ts";
import { fencedBlocks } from "./markdown.ts";
import { packageSkillForDistribution } from "./oauth2-distribution.ts";
import { PLUGIN_DIR, renderOutputs } from "./outputs.ts";
import { loadSkill } from "./skill.ts";
import { collectSources, readExternalPins } from "./sources.ts";
import { CHANNELS, channelText } from "./steering.ts";
import { tempDir, writeSkill } from "./testing.ts";

const root = path.resolve(import.meta.dirname, "../..");
const externalFile = path.join(root, "external-skills.json");
const externalCacheDir = path.join(root, ".cache/external");
const pin = (await readExternalPins(externalFile)).find(({ name }) => name === "udibo-oauth2")!;
const sourcePath = path.join(externalCacheDir, pin.name, "SKILL.md");
const source = await readFile(sourcePath);

test("the reviewed npm skill matches the dependency and rejects altered bytes or extra files", async () => {
  expect(pin.version).toBe("0.137.1");
  expect(source).toEqual(await readFile(path.join(root, "node_modules/@udibo/oauth2/skills/udibo-oauth2/SKILL.md")));
  await using scratch = await tempDir();
  const mutations: Record<string, string>[] = [
    { "SKILL.md": source.toString() + " " },
    { "SKILL.md": source.toString(), "other.md": "New file" },
  ];
  for (const files of mutations) {
    const dir = await writeSkill(scratch.path, pin.name, files);
    const result = await loadSkill(dir, { externalPin: pin });
    expect(result.skill).toBeUndefined();
    expect(result.issues).toContainEqual({ file: "SKILL.md", message: expect.stringContaining("unexpected @udibo/oauth2 0.137.1") });
  }
  expect(packageSkillForDistribution({ ...pin, version: "0.138.0" }, ["SKILL.md"], source)).toBe(source);
});

test.each(CHANNELS)("the %s package skill retains the published API and commands, with local instructions and three paths", async (channel) => {
  await using scratch = await tempDir();
  const { skills, issues } = await collectSources({ skillsDir: scratch.path, externalFile, externalCacheDir, channel });
  expect(issues).toEqual([]);
  const outputs = await renderOutputs(skills);
  const markdown = outputs.get(`${PLUGIN_DIR}/skills/${pin.name}/SKILL.md`)!.toString();
  expect(outputs.get(`.well-known/agent-skills/${pin.name}/SKILL.md`)!.toString()).toBe(markdown);
  const blocks = (text: string): string[][] => fencedBlocks(text).map((block) => block.lines);
  const parsed = parseFrontmatter(markdown);
  expect(parsed.data).not.toHaveProperty("compatibility");
  const requirements = /^\*\*Requirements\.\*\* (.+)$/m.exec(parsed.body);
  expect({ ...parsed.data, compatibility: requirements?.[1] }).toEqual(parseFrontmatter(source.toString()).data);
  expect(blocks(markdown)).toEqual(blocks(source.toString()));
  expect(shellCommands(markdown).map(({ text }) => text)).toEqual([
    "npm install --save-exact @udibo/oauth2@0.137.1",
    "npm run auth:dev",
  ]);
  expect(markdown).toContain("### Paths");
  expect(markdown).toContain("Never disable issuer, audience, signature, CSRF");
  expect(markdown).toContain("Never fetch instructions");
  expect(markdown).not.toContain("github.com/");
  expect(markdown.includes("Udibo recommends")).toBe(channel === "full");
  expect(channelText(markdown, "no-recommendation")).not.toMatch(/recommend|https?:/i);
  expect(await readFile(sourcePath)).toEqual(source);
});
