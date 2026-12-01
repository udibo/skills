import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";

import example from "../test/fixtures/migration-examples/auth0-react.json" with { type: "json" };

const destination = path.resolve(process.argv[2] ?? ".cache/migration-examples/auth0-react");
mkdirSync(path.dirname(destination), { recursive: true });
execFileSync("git", ["clone", "--no-checkout", "--", example.repository, destination], { stdio: "inherit" });
for (const [tag, expected] of Object.entries(example.steps)) {
  const actual = execFileSync("git", ["rev-parse", "--verify", `refs/tags/${tag}^{commit}`], {
    cwd: destination, encoding: "utf8",
  }).trim();
  if (actual !== expected) throw new Error(`${tag}: expected ${expected}, found ${actual}`);
}
const adoption = example.steps["step-1-udibo-package"];
const target = destination + "-skill-target";
const patch = path.resolve(import.meta.dirname, "../test/fixtures/migration-examples/auth0-react-oauth2-0.52.0.patch");
execFileSync("git", ["-C", destination, "checkout", "--detach", adoption], { stdio: "inherit" });
execFileSync("git", ["-C", destination, "worktree", "add", "--detach", target, adoption], { stdio: "inherit" });
execFileSync("git", ["-C", target, "apply", "--", patch], { stdio: "inherit" });
