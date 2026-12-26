import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";

import auth0React from "../test/fixtures/migration-examples/auth0-react.json" with { type: "json" };
import clerkReactRouter from "../test/fixtures/migration-examples/clerk-react-router.json" with { type: "json" };
import nodeOauth2Server from "../test/fixtures/migration-examples/node-oauth2-server.json" with { type: "json" };
import oauth2Server from "../test/fixtures/migration-examples/oauth2-server.json" with { type: "json" };

type Example = {
  manifest: { repository: string; steps: Record<string, string>; replay?: string };
  checkout: string;
  targets: { suffix: string; step: string; patch: string }[];
};

const EXAMPLES: Record<string, Example> = {
  "auth0-react": {
    manifest: auth0React,
    checkout: "step-1-udibo-package",
    targets: [{ suffix: "-skill-target", step: "step-1-udibo-package", patch: "auth0-react-oauth2-0.133.0.patch" }],
  },
  "clerk-react-router": {
    manifest: clerkReactRouter,
    checkout: "step-1-udibo-package",
    targets: [{ suffix: "-skill-target", step: "replay", patch: "clerk-react-router-oauth2-0.133.0.patch" }],
  },
  "oauth2-server": {
    manifest: oauth2Server,
    checkout: "step-1-udibo-package",
    targets: [
      { suffix: "-step-1", step: "step-1-udibo-package", patch: "oauth2-server-step-1-oauth2-0.133.0.patch" },
      { suffix: "-step-3", step: "step-3-user-import", patch: "oauth2-server-step-3-oauth2-0.133.0.patch" },
    ],
  },
  "node-oauth2-server": {
    manifest: nodeOauth2Server,
    checkout: "step-1-udibo-package",
    targets: [
      { suffix: "-step-1", step: "step-1-udibo-package", patch: "node-oauth2-server-step-1-oauth2-0.133.0.patch" },
      { suffix: "-step-3", step: "step-3-user-import", patch: "node-oauth2-server-step-3-oauth2-0.133.0.patch" },
    ],
  },
};

const name = process.argv[2] ?? "auth0-react";
const example = EXAMPLES[name];
if (!example) throw new Error(`unknown example "${name}"; use one of ${Object.keys(EXAMPLES).join(", ")}`);
const destination = path.resolve(process.argv[3] ?? `.cache/migration-examples/${name}`);
mkdirSync(path.dirname(destination), { recursive: true });
execFileSync("git", ["clone", "--no-checkout", "--", example.manifest.repository, destination], { stdio: "inherit" });
for (const [tag, expected] of Object.entries(example.manifest.steps)) {
  const actual = execFileSync("git", ["rev-parse", "--verify", `refs/tags/${tag}^{commit}`], {
    cwd: destination, encoding: "utf8",
  }).trim();
  if (actual !== expected) throw new Error(`${tag}: expected ${expected}, found ${actual}`);
}
execFileSync("git", ["-C", destination, "checkout", "--detach", example.manifest.steps[example.checkout]!], { stdio: "inherit" });
for (const { suffix, step, patch } of example.targets) {
  const target = destination + suffix;
  const patchFile = path.resolve(import.meta.dirname, "../test/fixtures/migration-examples", patch);
  const commit = step === "replay" ? example.manifest.replay! : example.manifest.steps[step]!;
  execFileSync("git", ["-C", destination, "worktree", "add", "--detach", target, commit], { stdio: "inherit" });
  execFileSync("git", ["-C", target, "apply", "--", patchFile], { stdio: "inherit" });
}
