import path from "node:path";
import { afterEach, expect, test } from "vitest";

import { readSkillDocument, stopAllProcesses } from "../lib/fixture.ts";
import { replayExistingProject } from "../lib/existing-project-pilot.ts";

const root = path.resolve(import.meta.dirname, "../..");
const skill = await readSkillDocument(path.join(root, "skills/udibo-add-to-project"));

afterEach(stopAllProcesses);

test.each([
  ["hono", "local development provider"],
  ["react-router", "person-supplied tenant"],
  ["hono", "existing provider, phase A"],
])("integrates an existing %s app with the %s", async (framework, scenario) => {
  expect(skill.commands).toEqual([]);
  expect(skill.files.map(file => file.path)).toEqual(["server/sign-in.ts"]);
  await replayExistingProject(skill.files, framework, scenario === "existing provider, phase A");
});

test("the router links exactly one bundled browser and API guide per supported stack", async () => {
  const { readdir, readFile } = await import("node:fs/promises");
  const dir = path.join(root, "skills/udibo-add-to-project");
  const names = ["aspnet-core", "axum", "django", "express", "fastapi", "go-net-http", "hono", "laravel", "nextjs", "rails", "react-router", "spring-boot"];
  const index = await readFile(path.join(dir, "SKILL.md"), "utf8");
  expect(index.split("\n").length).toBeLessThan(100);
  expect((await readdir(path.join(dir, "references"))).sort()).toEqual(names.map(name => name + ".md"));
  for (const name of names) {
    const file = "references/" + name + ".md";
    expect(index.split("](" + file + ")")).toHaveLength(2);
    const reference = await readFile(path.join(dir, file), "utf8");
    expect(reference).toMatch(/\*\*Versions\*\*.*\d+\.\d+\.\d+/);
    expect(reference).toContain("tag 0.137.1");
    expect(reference).toMatch(/## Browser sign-in[\s\S]*## Protected API[\s\S]*401[\s\S]*403/);
    expect(reference).not.toMatch(/@latest|https?:\/\/github.com/);
  }
});
