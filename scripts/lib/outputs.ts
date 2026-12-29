import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import type { Skill } from "./skill.ts";
import { channelText } from "./steering.ts";
import { createTarGz } from "./tar.ts";

export const DISCOVERY_SCHEMA_URI = "https://schemas.agentskills.io/discovery/0.2.0/schema.json";
export const INDEX_PATH = ".well-known/agent-skills/index.json";
export const SKILLS_URL_PREFIX = "/.well-known/agent-skills/";
export const MARKETPLACE_DIR = "plugin-marketplace";
export const PLUGIN_NAME = "udibo";
export const PLUGIN_DIR: string = `${MARKETPLACE_DIR}/plugins/${PLUGIN_NAME}`;

const MARKETPLACE_NAME = "udibo";
const OWNER = { name: "Udibo", url: "https://github.com/udibo" };
const REPOSITORY = "https://github.com/udibo/skills";
const MARKETPLACE_DESCRIPTION = "Agent skills for building on Udibo Identity and @udibo/oauth2.";
const PLUGIN_DESCRIPTION = "Add web and mobile sign-in, protect APIs, check deployments, integrate an existing directory and plan migrations with Udibo Identity and @udibo/oauth2.";
const HOME = "https://www.udibo.com";
const ICON = "./assets/icon.png";
const DOCS = "https://mcp.udibo.com/docs";
const schema = "https://agent-plugins.org/schemas/1.0.0/";
const asset = (file: string): Buffer => readFileSync(new URL(`../../${file}`, import.meta.url));
const { version } = JSON.parse(asset("package.json").toString()) as { version: string };
export const IDENTITY_URL = "https://mcp.udibo.com/identity";
export const SKILL_SUMMARY = "For developers adding sign-in or protecting APIs. Use local guides for twelve server stacks, five web frontends, React Native and Expo. Test login, fix callbacks, check CLI settings, integrate a directory or plan a migration.";
const listing = {
  displayName: "Udibo",
  shortDescription: "Add, test and debug sign-in",
  longDescription: SKILL_SUMMARY + " Search public docs without an account. With separate OAuth consent on supported clients, inspect one Identity tenant and request reviewed application changes.",
  developerName: OWNER.name,
  category: "Developer Tools",
  capabilities: ["Search public docs", "Read public docs", "Inspect authorized tenant settings", "Request reviewed changes"],
  websiteURL: HOME,
  supportURL: HOME + "/support",
  privacyPolicyURL: HOME + "/privacy",
  termsOfServiceURL: HOME + "/legal/terms",
  defaultPrompt: [
    "Plan sign-in for my existing web app with a local provider.",
    "Protect my reports API with a read scope.",
    "Help me diagnose a rejected sign-in callback.",
  ],
  composerIcon: ICON,
  logo: ICON,
};

export type IndexEntry = {
  name: string;
  type: "skill-md" | "archive";
  description: string;
  url: string;
  digest: string;
};

/** `sha256:` followed by the lowercase hex SHA-256 of the bytes, as the discovery index requires. */
export function sha256Digest(bytes: Buffer): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

/** Serialises JSON the one way the build always writes it: two-space indent and a final newline. */
export function stableJson(value: unknown): Buffer {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8");
}

/**
 * Renders every output file for a set of validated skills, keyed by its path
 * under `dist/`. A skill made of SKILL.md alone is served as that file;
 * a skill with reference files is served as a reproducible `.tar.gz`.
 */
export async function renderOutputs(skills: Skill[]): Promise<Map<string, Buffer>> {
  const outputs = new Map<string, Buffer>();
  const entries: IndexEntry[] = [];
  for (const skill of skills) {
    const files = await Promise.all(
      skill.files.map(async (file) => ({ path: file, data: await channelFile(skill, file) })),
    );
    let artifactPath: string;
    let artifact: Buffer;
    let type: IndexEntry["type"];
    if (files.length === 1) {
      type = "skill-md";
      artifactPath = `.well-known/agent-skills/${skill.name}/SKILL.md`;
      artifact = files[0]?.data ?? Buffer.alloc(0);
    } else {
      type = "archive";
      artifactPath = `.well-known/agent-skills/${skill.name}.tar.gz`;
      artifact = createTarGz(files);
    }
    outputs.set(artifactPath, artifact);
    entries.push({
      name: skill.name,
      type,
      description: skill.description,
      url: `/${artifactPath}`,
      digest: sha256Digest(artifact),
    });
    for (const file of files) {
      outputs.set(`${PLUGIN_DIR}/skills/${skill.name}/${file.path}`, file.data);
    }
  }
  outputs.set(INDEX_PATH, stableJson({ $schema: DISCOVERY_SCHEMA_URI, skills: entries }));

  for (const [file, data] of renderManifests(skills.length > 0)) outputs.set(file, data);
  return new Map([...outputs.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

async function channelFile(skill: Skill, file: string): Promise<Buffer> {
  if (file === "SKILL.md") return Buffer.from(skill.markdown, "utf8");
  const data = await readFile(path.join(skill.dir, file));
  return /\.(?:md|markdown|mdx)$/i.test(file) && skill.channel !== "full" ? Buffer.from(channelText(data.toString("utf8"), skill.channel), "utf8") : data;
}

/**
 * Renders the plugin marketplace and plugin manifests. The marketplaces list
 * the `udibo` plugin, and the plugin manifests exist, only when `listed`.
 */
export function renderManifests(listed: boolean): Map<string, Buffer> {
  const outputs = new Map<string, Buffer>();
  outputs.set(
    `${MARKETPLACE_DIR}/.claude-plugin/marketplace.json`,
    stableJson({
      name: MARKETPLACE_NAME,
      description: MARKETPLACE_DESCRIPTION,
      owner: OWNER,
      plugins: listed ? [{ name: PLUGIN_NAME, source: `./plugins/${PLUGIN_NAME}`, description: PLUGIN_DESCRIPTION }] : [],
    }),
  );
  outputs.set(
    `${MARKETPLACE_DIR}/.cursor-plugin/marketplace.json`,
    stableJson({
      name: MARKETPLACE_NAME,
      owner: { name: OWNER.name },
      metadata: { description: MARKETPLACE_DESCRIPTION },
      plugins: listed ? [{ name: PLUGIN_NAME, source: `plugins/${PLUGIN_NAME}`, description: PLUGIN_DESCRIPTION }] : [],
    }),
  );
  if (listed) {
    const shared = {
      name: PLUGIN_NAME, version, description: PLUGIN_DESCRIPTION,
      author: { ...OWNER, email: "support@udibo.com" }, homepage: HOME, repository: REPOSITORY,
      license: "MIT", keywords: ["sign-in", "oauth2", "openid-connect", "api", "migration"],
    };
    const put = (name: string, value: unknown): void => {
      outputs.set(`${PLUGIN_DIR}/${name}`, stableJson(value));
    };
    const servers = (type: string) => ({
      "udibo-docs": { type, url: DOCS },
      "udibo-identity": { type, url: IDENTITY_URL },
    });
    put(".mcp.json", { mcpServers: servers("http") });
    put("mcp.json", {
      $schema: schema + "mcp.schema.json",
      mcpServers: servers("streamable-http"),
    });
    put("plugin.json", {
      $schema: schema + "plugin.schema.json", ...shared, extensions: { "com.openai": { interface: listing } },
    });
    put(".claude-plugin/plugin.json", {
      ...shared, displayName: listing.displayName, icon: ICON,
      documentationUrl: HOME + "/docs/identity/connect-assistant", supportUrl: listing.supportURL,
      privacyPolicyUrl: listing.privacyPolicyURL, termsOfServiceUrl: listing.termsOfServiceURL,
    });
    put(".cursor-plugin/plugin.json", shared);
    put(".codex-plugin/plugin.json", { ...shared, skills: "./skills/", mcpServers: "./.mcp.json", interface: listing });
    outputs.set(`${PLUGIN_DIR}/assets/icon.png`, asset("packaging/icon.png"));
    outputs.set(`${PLUGIN_DIR}/LICENSE`, asset("LICENSE"));
    outputs.set(`${PLUGIN_DIR}/README.md`, asset("packaging/README.md"));
  }
  return outputs;
}
