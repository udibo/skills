import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { zipSync } from "fflate";
import { stringify } from "yaml";

import { formatIssue, repositorySources } from "./build.ts";
import { parseFrontmatter } from "./lib/frontmatter.ts";
import { IDENTITY_URL, PLUGIN_DIR, renderOutputs, SKILL_SUMMARY, stableJson } from "./lib/outputs.ts";
import { collectSources } from "./lib/sources.ts";

type Connection = "docs" | "identity";
const descriptions = {
  docs: "Search and fetch public Udibo docs without signing in. Use only public queries and page identifiers. This connector cannot inspect or change a tenant.",
  identity: "Sign in with OAuth to inspect applications and APIs in the selected tenant. The requested read scope includes credential IDs and lifecycle dates, never secret values. Results enter ChatGPT. Grant only View for Applications. Decline broader access if prompted. Revoke access in the dashboard. This update replaces public docs search in ChatGPT.",
};

// An MCP update must retain the first submission's server key, even when the URL changes.
const serverKey = "udibo-docs";
const identityAuth = {
  type: "oauth",
  authorizationUrl: "https://www.udibo.com/api/oauth2/authorize",
  tokenUrl: "https://www.udibo.com/api/oauth2/token",
  client: { mode: "cimd" },
  resource: IDENTITY_URL,
  defaultScopes: [],
  baseScopes: ["identity:applications:read"],
  oidcEnabled: false,
};

/** The anonymous and staged OAuth uploads are alternatives for one listing. */
export async function chatGptBundle(root: string, connection: Connection = "docs"): Promise<Buffer> {
  const { skills, issues } = await collectSources({ ...repositorySources(root), channel: "no-recommendation" });
  if (issues.length) throw new Error(issues.map(formatIssue).join("\n"));
  const identity = connection === "identity";
  const reviewFile = identity ? "review-identity.json" : "review.json";
  const review = JSON.parse(await readFile(new URL("../packaging/" + reviewFile, import.meta.url), "utf8"));
  const description = descriptions[connection];
  const files: Record<string, Buffer> = {};
  for (const [path, bytes] of await renderOutputs(skills)) {
    if (!path.startsWith(PLUGIN_DIR + "/")) continue;
    const name = path.slice(PLUGIN_DIR.length + 1);
    if (name === ".codex-plugin/plugin.json") {
      const manifest = JSON.parse(bytes.toString());
      manifest.description = "Add web and mobile sign-in, protect APIs, check deployments and plan migrations with Udibo Identity and @udibo/oauth2.";
      manifest.interface.longDescription = SKILL_SUMMARY + " " + description;
      manifest.interface.capabilities = identity
        ? ["Check sign-in endpoints", "Check application and API configuration"]
        : ["Search public docs", "Read public docs"];
      const publication = { release_notes: (identity
        ? "Updates the connection for the existing Udibo listing. "
        : "Fifteen skills cover web and native sign-in, API protection, CLI checks, directory access and migration, including how to keep removed users out. ") + description };
      manifest.extensions = { "com.openai": { review, publication } };
      files[name] = stableJson(manifest);
    } else if (name === ".mcp.json") {
      const { url } = JSON.parse(bytes.toString()).mcpServers[identity ? "udibo-identity" : serverKey];
      const auth = identity ? identityAuth : { type: "none" };
      const server = { url, extensions: { "com.openai": { auth } } };
      files[name] = stableJson({ mcpServers: { [serverKey]: server } });
    } else if (name === "README.md") {
      const template = await readFile(new URL("../packaging/chatgpt.md", import.meta.url), "utf8");
      files[name] = Buffer.from(template.replace("{{connection}}", description));
    } else if (name.endsWith("/SKILL.md")) {
      // The importer warns on metadata. Preserve the installation instructions verbatim.
      const { data, body } = parseFrontmatter(bytes.toString());
      delete data["metadata"];
      files[name] = Buffer.from("---\n" + stringify(data, { lineWidth: 0 }) + "---\n" + body);
    } else if (name.startsWith("skills/") || ["LICENSE", "assets/icon.png"].includes(name)) {
      files[name] = bytes;
    }
  }
  return Buffer.from(zipSync(files, { level: 9, mtime: new Date(1980, 0, 1) }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await writeFile("packaging/udibo-chatgpt.zip", await chatGptBundle(process.cwd()));
  await writeFile("packaging/udibo-chatgpt-identity.zip", await chatGptBundle(process.cwd(), "identity"));
}
