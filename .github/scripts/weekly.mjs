import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const fixtures = resolve("test/fixtures/migration-examples");
const json = path => JSON.parse(readFileSync(path, "utf8"));
const pkg = json("package.json");
const pinned = (pkg.dependencies ?? {})["@udibo/oauth2"] ?? pkg.devDependencies["@udibo/oauth2"];
const latest = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(latest)) throw Error("Expected a stable npm release");
const conflicts = [], stale = [];
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const dir = mkdtempSync(join(tmpdir(), "check-migration-"));
try {
  for (const file of readdirSync(fixtures).filter(f => f.endsWith(".json"))) {
    const { repository, steps, replay } = json(join(fixtures, file));
    const name = file.slice(0, -5);
    if (repository !== "https://github.com/udibo/migrate-from-" + name + ".git") throw Error(file);
    const repo = join(dir, name);
    git("clone", "--quiet", "--no-checkout", "--no-tags", "--", repository, repo);
    const targets = replay ? [["", replay]] : name === "auth0-react" ?
      [["", steps["step-1-udibo-package"]]] :
      [["-step-1", steps["step-1-udibo-package"]], ["-step-3", steps["step-3-user-import"]]];
    for (const [suffix, sha] of targets) {
      const patch = name + suffix + "-oauth2-" + pinned + ".patch";
      git("-C", repo, "read-tree", sha);
      try {
        git("-C", repo, "apply", "--cached", "--", join(fixtures, patch));
      } catch (error) {
        if (error.status !== 1 && error.status !== 128) throw error;
        conflicts.push(patch);
        continue;
      }
      const result = JSON.parse(git("-C", repo, "show", ":package.json"));
      const lock = JSON.parse(git("-C", repo, "show", ":package-lock.json"));
      if (result.dependencies["@udibo/oauth2"] !== latest ||
          lock.packages[""].dependencies["@udibo/oauth2"] !== latest ||
          lock.packages["node_modules/@udibo/oauth2"].version !== latest) stale.push(patch);
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
const list = names => names.length ? names.map(name => "- `" + name + "`").join("\n") : "None.";
console.log("Published @udibo/oauth2 " + latest + " · repository pin " + pinned);
console.log("\n### Cannot apply to the pinned commit\n" + list(conflicts));
console.log("\n### Apply but target a different version\n" + list(stale));
if (latest !== pinned || conflicts.length || stale.length) {
  console.log("\nUpdate the package and replay patches together, then run CI before merging.");
  process.exitCode = 2;
}
