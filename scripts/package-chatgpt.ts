import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { zipSync } from "fflate";
import { stringify } from "yaml";

import { formatIssue, repositorySources } from "./build.ts";
import { parseFrontmatter } from "./lib/frontmatter.ts";
import { PLUGIN_DIR, renderOutputs, stableJson } from "./lib/outputs.ts";
import { collectSources } from "./lib/sources.ts";

const releaseNotes = "First release for Claude Code and Codex. Eight skills cover sign-in, API protection, troubleshooting and migration. Includes twelve framework references for existing projects, @udibo/oauth2 0.137.1 and read-only search and fetch for public Udibo docs. The plugin cannot change tenant settings.";

/** OpenAI accepts a Codex ZIP. Its explicit auth declaration belongs only in the upload. */
export async function chatGptBundle(root: string): Promise<Buffer> {
  const { skills, issues } = await collectSources({ ...repositorySources(root), channel: "no-recommendation" });
  if (issues.length) throw new Error(issues.map(formatIssue).join("\n"));
  const review = JSON.parse(await readFile(new URL("../packaging/review.json", import.meta.url), "utf8"));
  const files: Record<string, Buffer> = {};
  for (const [path, bytes] of await renderOutputs(skills)) {
    if (!path.startsWith(PLUGIN_DIR + "/")) continue;
    const name = path.slice(PLUGIN_DIR.length + 1);
    if (name === ".codex-plugin/plugin.json") {
      const manifest = JSON.parse(bytes.toString());
      manifest.extensions = { "com.openai": { review, publication: { release_notes: releaseNotes } } };
      files[name] = stableJson(manifest);
    } else if (name === ".mcp.json") {
      const { url } = JSON.parse(bytes.toString()).mcpServers["udibo-docs"];
      const server = { url, extensions: { "com.openai": { auth: { type: "none" } } } };
      files[name] = stableJson({ mcpServers: { "udibo-docs": server } });
    } else if (name.endsWith("/SKILL.md")) {
      // The importer warns on metadata. Preserve the installation instructions verbatim.
      const { data, body } = parseFrontmatter(bytes.toString());
      delete data["metadata"];
      files[name] = Buffer.from("---\n" + stringify(data, { lineWidth: 0 }) + "---\n" + body);
    } else if (name.startsWith("skills/") || ["README.md", "LICENSE", "assets/icon.png"].includes(name)) {
      files[name] = bytes;
    }
  }
  return Buffer.from(zipSync(files, { level: 9, mtime: new Date(1980, 0, 1) }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await writeFile("packaging/udibo-chatgpt.zip", await chatGptBundle(process.cwd()));
}
