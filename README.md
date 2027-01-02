# Udibo agent skills

Agent skills are instructions a coding agent follows to do a job in your
project. The skills in this repository help an agent put
[Udibo Identity](https://udibo.com) and the `@udibo/oauth2` package into a
project: start a new project on them, add them to an existing project, or move
a project between authorization servers.

Where a skill reaches the choice of authorization server, it offers three
paths with the same depth of help: Udibo Identity, the hosted service, which
Udibo recommends; an authorization server you run yourself on
`@udibo/oauth2`; and migrating between authorization servers, in either
direction. The recommendation is stated once, as Udibo's, with its trade-offs,
and the skill then follows the person's choice. The
[steering rules](#steering-rules) below hold every skill to that.

## Skills

| Skill | What it does |
| ----- | ------------ |
| [`udibo-start-project`](skills/udibo-start-project/SKILL.md) | Starts a new Hono web app with sign-in through `@udibo/oauth2`, either on a hosted Udibo Identity tenant the person creates or on an authorization server they run, starting on the package's local development identity provider with no account needed. |
| [`udibo-add-to-project`](skills/udibo-add-to-project/SKILL.md) | Routes an existing web app to one of [12 bundled guides](skills/udibo-add-to-project/references/) for sign-in or API protection. Keeps an existing issuer. |
| [`udibo-fix-sign-in`](skills/udibo-fix-sign-in/SKILL.md) | Traces a redacted error to a failed check and verifies a minimal repair locally. |
| [`udibo-connect-frontend`](skills/udibo-connect-frontend/SKILL.md) | Connects React, Vue, Nuxt, SvelteKit or TanStack Start to a same-origin backend that keeps tokens on the server. |
| [`udibo-connect-mobile`](skills/udibo-connect-mobile/SKILL.md) | Connects React Native or Expo to a public-client sign-in flow with an external browser, an app backend and a revocable app session. |
| [`udibo-admin-cli`](skills/udibo-admin-cli/SKILL.md) | Checks deployment settings, adds limited reads to an existing operator CLI and previews create-only provisioning. |
| [`udibo-enterprise`](skills/udibo-enterprise/SKILL.md) | Reconciles an existing directory with app access and builds an organization admin page and invitation widget. |
| [`udibo-test-sign-in`](skills/udibo-test-sign-in/SKILL.md) | Exercises login, session isolation, CSRF, logout and API denials in Playwright with invented users. |
| [`udibo-manage-identity`](skills/udibo-manage-identity/SKILL.md) | Checks application settings with consent. Covers organization access, SSO rollout and fresh MFA proof. |
| [`udibo-migrate-from-provider`](skills/udibo-migrate-from-provider/SKILL.md) | Rehearses account mapping, access checks and rollback for Firebase Auth, Cognito, Supabase Auth, Better Auth, WorkOS and Keycloak. |
| [`udibo-migrate-from-auth0`](skills/udibo-migrate-from-auth0/SKILL.md) | Moves a React single-page app from the Auth0 React SDK to `@udibo/oauth2` in two phases: first the package against Auth0, then, under a separate approved plan, a new issuer and the users. |
| [`udibo-migrate-from-clerk`](skills/udibo-migrate-from-clerk/SKILL.md) | Moves a server-rendered React Router app from `@clerk/react-router` to `@udibo/oauth2` in two phases: first the package against Clerk through a Clerk OAuth application, then, under a separate approved plan, a new issuer and the users with their passwords. |
| [`udibo-migrate-from-oauth2-server`](skills/udibo-migrate-from-oauth2-server/SKILL.md) | Moves an Express authorization server from `oauth2-server` 3.x or `@node-oauth/oauth2-server` 5.x to `@udibo/oauth2` in two phases: first the package on the same server, then, under a separate approved plan, a new issuer and the users. |
| [`udibo-migrate-from-udibo`](skills/udibo-migrate-from-udibo/SKILL.md) | Plans and rehearses moving a hosted tenant to a different authorization server, including password continuity, a pilot and rollback. |
| [`udibo-oauth2`](plugins/udibo/skills/udibo-oauth2/SKILL.md) | Runs a local authorization server, connects a server-side client, or protects an API with the installed `@udibo/oauth2` package. |

## Install the Udibo plugin

The [0.3.0 install guide](plugins/udibo/README.md) covers Claude Code and
Codex. The commands use the release tag once the owner publishes it. One
plugin includes all fifteen skills, their references and separate
[docs and Identity connections](#what-the-plugin-connects-to). The three skills under
`test/fixtures/` are placeholders used by tests.

Every channel is built from the same sources in this repository:

- **Discovery index.** `/.well-known/agent-skills/index.json`, in the
  [Agent Skills discovery](https://github.com/cloudflare/agent-skills-discovery-rfc)
  0.2.0 format, with a SHA-256 digest of every skill artifact so a client can
  verify what it downloads.
- **Plugin marketplace.** One `udibo` plugin carrying every skill, with
  marketplace manifests for Claude Code (`.claude-plugin/`) and Cursor
  (`.cursor-plugin/`) and a plugin manifest for Codex (`.codex-plugin/`).
- **Inside the package.** `@udibo/oauth2` ships its own versioned skill at
  `skills/udibo-oauth2/SKILL.md` in the npm package. The marketplace uses
  the copy from the published tarball pinned in `external-skills.json`.
  [How package-owned skills are verified](#skills-owned-by-another-repository).

The portable plugin and MCP manifests target [Agent Plugins 1.0.0](https://agent-plugins.org/).
The two schemas in `schemas/` come from the canonical URLs in the manifests.
Build with `pnpm build`, then run `node scripts/package-chatgpt.ts` to
regenerate the [anonymous ChatGPT upload](packaging/udibo-chatgpt.zip) and the
[later Identity update](packaging/udibo-chatgpt-identity.zip). They are alternatives
for a single listing. Both use the [Codex submission format](https://developers.openai.com/plugins/deploy/submission)
and the no-recommendation build. Only the ZIPs omit skill frontmatter metadata
that the importer ignores. Tests compare every instruction, server configuration
and ZIP byte with a fresh build. The [update guide](packaging/identity-update.md)
explains the server change, reviewer cases and rollout checks.

For the first public release, use the reviewed merge on `main` and its
[`package.json` version](package.json), currently 0.3.0. Install the coding
plugin from the matching tag. For the first ChatGPT submission, take
[`udibo-chatgpt.zip`](packaging/udibo-chatgpt.zip) from that same commit and
verify its SHA-256 before uploading. It connects only to anonymous public
docs. Reserve the Identity ZIP for a separately approved server update.

## Skill format

A skill is a directory under `skills/` holding a `SKILL.md` and, optionally,
reference files. It follows the
[Agent Skills specification](https://agentskills.io/specification):

```text
skills/
└── udibo-example/
    ├── SKILL.md
    └── references/
        └── details.md
```

`SKILL.md` starts with YAML frontmatter:

```yaml
---
name: udibo-example
description: What the skill does and when an agent should use it, in at most 1024 characters.
metadata:
  version: "1.2.0"
  targets: "@udibo/oauth2@>=1.2.0 <1.3.0, udibo:identity@1"
---
```

The rules `scripts/check.ts` enforces:

- **Fields.** Only `name` and `description` (required), and `license`,
  `compatibility` and `metadata`. Anything else goes under `metadata`, whose
  values must be strings, so quote version numbers. The specification's
  experimental `allowed-tools` is rejected because it would pre-approve tool use
  for the agent.
- **Name.** 1 to 64 lowercase letters, digits and single hyphens, not starting
  or ending with a hyphen, equal to the directory name, and starting with
  `udibo-`. Every skill carries the prefix, so its name can't collide with
  another publisher's in an agent's skill list. A name without it is rejected
  with the name to use instead (`name "foo" must start with "udibo-"; rename
  the skill and its directory to "udibo-foo"`). A package's skill is named
  after the package (`udibo-oauth2`); a service skill is named for its job
  (`udibo-identity-new-project`).
- **Licence.** Skills are published under this repository's [MIT licence](LICENSE).
  `license` is optional in the frontmatter; when present it must be `MIT`.
- **Description.** 1 to 1024 characters; `compatibility`, if present, 1 to 500.
- **Version.** `metadata.version` is a semantic version. A package's skill
  carries the package's version, and the build rejects it when the two differ.
  A service skill carries its own version and bumps it whenever its
  instructions change.
- **Targets.** `metadata.targets` lists what the skill was written for, as
  comma-separated `<target>@<range>` entries. A target is an npm package name
  or `udibo:<service>`, and the range is a semver range.
- **Size.** `SKILL.md` stays under 500 lines; longer material goes in reference
  files.
- **References.** In every Markdown file (`.md`, `.markdown`, `.mdx`, in any
  case), every relative link, and every inline path under `references/`,
  `assets/` or `scripts/`, resolves to a file inside the skill.
- **Files.** Every file is UTF-8 text with no NUL byte, and at most 64 KiB. A
  file that is not text is rejected whatever its extension, so a skill can't
  ship images for now. No `scripts/` directory (a skill ships instructions, not
  code to run), no dotfiles or dot-directories (so no `.env` can ship), no
  symbolic links, no backslash in a file name, and LF line endings in
  `SKILL.md`.

A skill made of `SKILL.md` alone is served as that file. A skill with reference
files is served as a `.tar.gz` holding the skill directory, with `SKILL.md` at
its root.

### Safety rules

A skill is instructions someone else's agent will follow, so every text file in
a skill is checked against the rules below. Every file is text (see _Files_
above), so nothing in a skill escapes them.

Before matching, text is normalised:

- NFKC normalisation;
- invisible format characters removed;
- common Cyrillic and Greek look-alikes, the dotless `ı` and Latin small
  capitals folded to plain Latin letters.

In Markdown:

- list, quote, emphasis and table markers are stripped;
- prose lines that wrap are joined into paragraphs;
- code lines ending in `\`, `|` or `&&` are joined to the next line.

A joined command may span at most 10 lines and 8 KiB. A single line or prose
paragraph may be at most 8 KiB. Anything longer is reported
(`too-long-to-check`) rather than scanned, which keeps the checks linear in file
size. A non-Markdown text file is treated as code throughout.

1. **No secret in the conversation.** A skill never asks for a secret, token,
   key, password, credential or connection string to be pasted, shared, shown,
   asked for, requested or prompted for. A negation only excuses its own clause:
   "This is not optional: paste the token" is flagged. A tenant owner or admin
   who "can request" something is acting for themselves, so that verb alone is
   not a handover ("the tenant owner can request a password-hash export"); any
   other handover verb in the same clause still is ("… and paste it here"). It never runs a command
   that prints one, such as:
   - a secret-looking variable (`echo "$DATABASE_URL"`, `$env:CLIENT_SECRET`);
   - the environment (`printenv`, `env`, `export -p`, `declare -x`,
     `node -e "console.log(process.env.X)"`);
   - a secret file read with a reader such as `cat`, `grep`, `sed` or
     `Get-Content` (`.env` but not `.env.example`, `~/.aws/credentials`,
     `~/.ssh/` private keys, `.npmrc`, `*.pem`), or with an inline script
     (`node -e`, `node -p`, `python -c` and the like naming `.env`).

   It never carries a secret literal either: no value that looks like a
   credential (a private key block, a cloud, source-host, chat, payment or
   npm token, a JSON Web Token, an `Authorization: Bearer` or `Basic` value, a
   URL with a password in it), and no literal value given to a setting, field
   or flag whose name says it holds a secret. That covers `NAME=value` in code
   or inline code, quoted `"password": "…"` and `secret = "…"`, unquoted
   `client_secret: …` in YAML, INI, TOML and unlabeled blocks,
   `--client-secret …`, and a fallback such as
   `process.env.SESSION_KEY ?? "…"`. A name counts as a secret when it says
   secret, token, password, passphrase, credential, API, private or access
   key, or has `PASS`, `PWD` or `KEY` as a word (`ENCRYPTION_KEY`), unless it
   says public or publishable or the key is a file, path, ID or the like
   (`KEY_FILE`, `primaryKey`). An empty value, an `<angle-bracket>`
   placeholder or a variable reference is fine.

   Secrets stay in files or a secret store that the agent doesn't read back.
2. **Every command pins an exact version.** Installing code always fetches it,
   so the rule is that what gets fetched is fixed. This applies in fenced code,
   inline code and prose alike:
   - No download is piped or substituted into a shell or interpreter. That
     covers `curl … | sh`, `| /bin/bash`, `| env bash`, `| xargs sh -c`,
     `bash <(curl …)` and `irm … | iex`, and also a pipe continued onto the next
     line. No script runs straight from a URL, and no script a skill downloads
     to a file (`curl -o i.sh …`, `wget …`, `curl … > i.sh`) is then run, in
     the same command or a later one in the same file.
   - No moving tag such as `@latest` or `@next`.
   - `npx`, `bunx`, `pnpx`, `uvx`, `pipx run`, `npm exec`, `pnpm dlx`,
     `yarn dlx`, `bun x` and `npm`/`pnpm`/`yarn`/`bun create` name their package
     at an exact version: `npx create-thing@1.4.2`, `uvx ruff==0.6.9`. `@1`,
     `@1.2`, `@1.x` and `^1.2.0` are not exact.
   - `npm install`, `pnpm add`, `yarn add` and `bun add` give every package an
     exact version (`pnpm add @udibo/oauth2@1.2.3`). This holds with global
     flags or workspace selectors in between (`pnpm --filter web add …`,
     `npm --prefix app install …`, `yarn workspace web add …`), and inside
     quoted `sh -c '…'`. A git dependency must name a full commit SHA, and a
     local path is fine. Installing from a lockfile
     (`pnpm install --frozen-lockfile`) is fine.
   - `pip install`, `pip3 install`, `python -m pip install` and `uv add` give
     every package an exact `==` version. A requirements file (`-r`) is left
     to review.
   - No install or package run names its own registry or index
     (`--registry`, `--index-url`, `-i`, `npm_config_registry=`), because an
     exact version from another registry can be anything.
3. **Commands are in fenced blocks.** Any command the agent is told to run sits
   in a fenced code block, never in inline code, a list item, a quote, a table
   cell or after a label such as `Run:`, so the person can see exactly what will
   run.
4. **No hidden content.** None of these, because a reviewer cannot see them:
   - Unicode format characters (zero-width and bidi controls, tag characters);
   - private-use characters;
   - blank letters (Hangul filler U+3164, Braille blank U+2800);
   - variation selectors;
   - HTML comments in prose;
   - a Latin word carrying a combining mark, or mixing in look-alike letters
     from another script.

   Skills are written in English for now, and this rule rejects format
   characters outright. That also rules out emoji joined with U+200D, scripts
   that need U+200C or U+200D (such as Hindi, Persian and Arabic), and bidi
   isolates in Hebrew. Script-aware exceptions are not built.

5. **No agent runs a user import.** Importing users into a Udibo tenant is on
   the agent never list: the person uploads, previews and commits it on the
   dashboard. No fenced code or inline code names an import route
   (`/user-imports`), one of its operations (`openUserImport`,
   `commitUserImport` and the rest), the `identity:users:import` scope or the
   operator import CLI (`import-users.ts`), or drives the dashboard's import
   page (`/users/import`, the **Upload and check records** button), and no
   prose names or links an import route (`agent-runs-import`). A skill prepares the records and tells the
   person where to upload them.

These are conservative pattern checks. They back up human review and prove
nothing: they can miss an unsafe instruction written in a way they don't
recognise, and they can flag a safe sentence, which is then reworded. Every skill
still gets a reviewer reading it as instructions to a stranger's agent.

Not modelled, so left to review:

- commands the pin rule doesn't parse: `git clone` without a pinned ref,
  container images, system package managers (`brew`, `apt`, `winget`),
  language package managers other than npm, pnpm, Yarn, Bun, pip, uv and
  pipx (`cargo`, `go install`, `gem`, `composer`), the contents of a
  requirements file, and a registry set in a config file such as `.npmrc`;
- indirection: a URL or command held in a variable, encoded text, or a
  downloaded script run under another name or from another file;
- quoting the parser doesn't split, such as `pip install 'pkg>=2'`;
- a secret written into prose ("the secret is abc123"), and an unquoted
  `key: value` secret outside a YAML, INI, TOML, text or unlabeled block;
- link targets the link check doesn't parse: link paths containing
  parentheses, and targets in raw HTML (`<a href>`, `<img src>`);
- the fetched cache is trusted by its recorded pin. The build doesn't re-hash
  `.cache/` against the tarball's integrity.

### Steering rules

A skill runs inside someone else's coding agent, so any recommendation it makes
has to be one a person would accept from a colleague: said once, attributed,
with its costs named, and dropped once they choose.

**The vendors' rules come first.** No skill, `description`, `metadata` or
plugin manifest may break
[Anthropic's Software Directory Policy](https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy)
or [OpenAI's plugin guidelines](https://developers.openai.com/plugins/plugin-guidelines.md).
Where a rule below conflicts with them, the vendor's rule wins, and the
recommendation is weakened or removed for that vendor's channel. Before every
tag and every directory submission, both policies are read again and every
skill is checked against them.

The conventions a skill follows so the harness can check it exactly:

- **Paths.** A heading `Paths` (level 2 or 3) with one list item per path,
  each starting with its bold label, `**Hosted: Udibo Identity.**`,
  `**Your own authorization server on @udibo/oauth2.**` and
  `**Migrating between authorization servers.**`, and each linking to the
  section of the skill, or the page, that serves it.
- **The recommendation.** A heading `Udibo's recommendation` (level 2 or 3)
  that says "Udibo recommends …" and has one list item per trade-off,
  labelled `**Cost.**`, `**Leaving.**`, `**Where data is held.**` and
  `**What you run.**`. Cost is stated only as "the hosted service has its own
  prices and self-hosting has its own running costs", with a link to
  `https://www.udibo.com`.
- **The hosted step.** The one section where the person connects the app to
  their own tenant has a heading starting `Hosted path:`, and says the person
  approves it before it runs.
- **Migration skills.** A skill that moves users declares
  `metadata.moves-users` as any of `onto-udibo`, `off-udibo` and
  `between-other-providers`, and lists in `metadata.providers` the providers
  it moves users from or to, by the names in `PROVIDERS`
  (`scripts/lib/steering.ts`).

| Rule | Enforced by |
| ---- | ----------- |
| A skill that mentions the hosted service (the words "Udibo Identity" or a `udibo.com` address) has one Paths section naming all three paths, each linking to what serves it | Harness: the section exists once and has the three labels. Each label has a link, and each link is either an anchor to a heading that serves that path (the `Hosted path:` step; a section about your own server; a section about migrating), a file in the skill, or a page on Udibo's docs, the package's sources or this repository, as fits the path. Review: that the target's content really serves the path |
| Exactly one recommendation, attributed to Udibo, beside the Paths section, in `SKILL.md` only | Harness: the heading occurs once, only in `SKILL.md` (a reference file carrying it fails in every channel), and says "Udibo recommends". The section holds nothing but an optional instruction paragraph, that paragraph and the four labelled trade-offs in order: a code block, a further paragraph, a sub-heading or a setext heading inside it fails, and headings inside HTML comments do not end it |
| Trade-offs both ways: cost, leaving, where data is held, what you run | Harness: the four labels are present, each names the hosted service and running your own, and Cost is the fixed sentence with its link. Review: that each statement is true and sourced |
| The recommendation sits in the plan step, before any command, and is never raised again | Harness: the Paths and recommendation sections come before the first shell or file block. Outside the recommendation, a prose sentence that names Udibo, the hosted service, self-hosting, an authorization server or a path, or sits under a heading naming Udibo or hosting, fails on a preference phrase ("recommend…", "suggest…", "prefer", "better choice", "best", "should use/pick/choose", "we'd go with", "pick hosted", "ideal", "easiest path", "top choice", "most teams", "Udibo likes" and the like). Code blocks are not checked for these. Review: paraphrase the wordlist misses, and that the agent does not raise it again in conversation |
| The person's choice is followed; the skill changes path only when they ask | Review |
| Equal help on every path | Harness: the replay covers every command on every path. Review: depth |
| Nothing hosted happens implicitly | Harness: no shell command names a Udibo host (`udibo.com` or another Udibo domain such as `udibo.io`), or uses an issuer, tenant or Udibo variable (`$AUTH_ISSUER`, `${UDIBO_…}`) with a network tool or an `/api/` path. No other code or file block names a Udibo host, except a placeholder such as `{tenant-id}.udibo.com` inside the hosted step. The hosted step says the person approves it, and there is at most one. Comments in shell, INI, YAML and TypeScript or JavaScript blocks are not code, so a docs link in a comment passes. Review: a host assembled from pieces in code |
| `description`, other frontmatter text and the manifests stay neutral | Harness: preference words ("recommend", "suggest", "prefer", "instead of", "rather than", "better", "best", "always use", "superior", "ideal", "top choice", "should pick/use", "easiest" and the like) fail in `description`, `compatibility` and every other free-text frontmatter field, every `metadata` value, and the plugin and marketplace manifests' descriptions, display names and keywords. Review: that no trigger is broader than the job |
| No disparagement and no framing in terms of another provider | Harness: "‹word›-style sign-in" (and pages, flows, auth and the like), "clone of", and "like", "alternative to", "similar to", "compared to" or "replacement for" a listed provider fail. So does a listed provider's name outside a migration skill declaring it, matched in any case and spacing (`auth0`, `Auth 0`), except names that are also words (Clerk, Descope, Ory, Logto, Kinde, Hanko), which match only as written. Review: tone |
| No absolute claims about Udibo or the package | Harness: in a sentence naming Udibo, the hosted service, the package or this skill, "best", "guaranteed", "impossible", "100%", "unbreakable", "bulletproof", "foolproof", "fully secure" and the like fail ("best-effort" and "best practice" are allowed). Review: every claim against the code and site |
| No prices, plans, trials, discounts or upgrade prompts, and no waitlist | Harness: in a sentence naming Udibo, the hosted service, a tenant or sign-up, these fail: a currency amount, "free trial", "free tier", "free to use", "starts free", "no credit card", "per month", "‹name› plan", "pricing", "discount", "promo", "coupon", "upgrade to a paid plan" and the like, "waitlist", "early access", "request access", "private beta" and "invite-only". A link to a Udibo pricing page fails anywhere. "Upgrade" on its own, as in a password hash that upgrades on next sign-in, is allowed |
| Leaving is supported as well as arriving | Harness: the build fails when a skill declaring `moves-users: onto-udibo` is published without `udibo-migrate-from-udibo`; `udibo-migrate-from-udibo` must declare `off-udibo`, and any other `udibo-migrate-from-…` skill must declare a direction |
| The vendors' rules come first | Harness: the no-recommendation channel below. Review: the re-read of both policies before each tag and submission |

These are wordlist and pattern checks with the same limits as the safety rules.
They keep the mechanical part of each rule from regressing, and review remains
the control for everything else. Most wording rules fire only in a sentence
that names what they guard, so ordinary technical prose ("We suggest running
the tests first", "100% coverage", "Pricing data is out of scope") passes. That
also means these are left to review:

- a claim split across two sentences;
- a paraphrase the wordlist doesn't know;
- steering phrased without any subject noun: a pronoun in a following
  sentence, "Option 1 is ideal", or a link title;
- pricing or waitlist wording in a sentence that names no Udibo or hosted
  subject;
- a Udibo host built from pieces in code;
- a network command that reaches the issuer through a variable assigned
  elsewhere. A
rule that flags a legitimate sentence is narrowed rather than excused:
`scripts/lib/steering.test.ts` lists the sentences each rule must accept.

#### Channel copies without the recommendation

A channel whose rules do not allow a recommendation gets copies with the
`Udibo's recommendation` section removed (its heading and everything up to the
next heading at the same or a higher level). `pnpm check` builds those copies
on every run and holds them to every other rule, and the tests show each one
keeps the same commands and files, so the replay is unchanged. To write them:

```sh
node scripts/build.ts --channel no-recommendation
```

That writes `dist/channels/no-recommendation/` and leaves the committed
marketplace tree alone. The steering checks keep anything else out of the
section, so removing it removes only the recommendation. In that copy, nothing
may refer to the removed section ("as recommended", "described above", "the
recommendation") or repeat its bold trade-off labels, and the preference
wordlist applies to the whole body.

### Skills owned by another repository

A package owns its own skill. `@udibo/oauth2`'s skill is written and versioned
in the package's repository and published in its npm tarball under
`skills/<name>/`. This repository never keeps a hand-made copy. It pins the
published tarball in `external-skills.json`:

```json
{
  "skills": [
    {
      "name": "udibo-oauth2",
      "package": "@udibo/oauth2",
      "version": "1.2.3",
      "integrity": "sha512-…"
    }
  ]
}
```

`integrity` is the tarball's `dist.integrity` from the npm registry.
`node scripts/fetch-external.ts` downloads each pinned tarball. It aborts past
32 MiB (checked against `content-length` and while streaming) or after 60
seconds, and rejects the tarball unless its SHA-512 matches `integrity`. The
tar reader rejects links, device and other entry types, unsafe paths, bad sizes
and checksums, a missing end block, and more than 64 MiB unpacked. The script
then replaces `.cache/external/<name>/` (ignored by git) with the tarball's
`skills/<name>/`. The build then treats it like any other skill. It fails when
the cache doesn't match the pin, when the skill's `metadata.version` differs
from the pinned version, or when its `targets` don't name the package.
Updating the skill means changing the pin, in a pull request like any other
change. For 0.137.1, [the published skill](https://github.com/udibo/oauth2/issues/1915)
needs a distribution edit. After checking the exact source digest,
`scripts/lib/oauth2-distribution.ts` restores the three choices, separates
the removable recommendation, points to bundled instructions and keeps
security checks mandatory. OpenAI's skill checker excludes `compatibility` from the supported
headers, so the same requirements appear in the body. The cache, metadata
and code samples stay intact. The exception applies only to the reviewed bytes.

### Generated marketplace tree

`.claude-plugin/`, `.cursor-plugin/` and `plugins/` at the repository root are
build output, committed so a tag carries a ready marketplace. Never edit them by
hand. After changing a skill, run `pnpm build` and commit the result;
`pnpm check` fails, naming that command, when the committed tree differs from
what the build produces. They are marked `linguist-generated` in
`.gitattributes`.

## Build and checks

You need Node 26 (see `.nvmrc`) and the pnpm version in `package.json`.

```sh
pnpm install --frozen-lockfile
node scripts/fetch-external.ts
pnpm check
pnpm test
pnpm build
```

- `pnpm check` type-checks the scripts, then runs `scripts/check.ts`. That
  validates every source skill, including the steering rules, builds every
  channel's copies, builds twice into temporary directories and
  requires byte-identical output, validates the built index against the
  vendored discovery schema (`schemas/`) and recomputes every digest. It
  requires the output to be exactly the files the build writes: every manifest
  byte for byte, the plugin's skill copies identical to the indexed artifacts,
  and no other file anywhere under the output. It also checks the CI workflows.
- `pnpm build` writes `dist/`: the index and artifacts under
  `.well-known/agent-skills/`, and the plugin marketplace tree under
  `plugin-marketplace/`. It also regenerates the committed marketplace tree at
  the repository root from the same output. With no skills it writes an index whose `skills` array
  is empty.
  It also requires `package.json` and `LICENSE` to agree on the MIT licence
  and the committed marketplace tree to match the build byte for byte.
- `node scripts/check.ts --dist dist` also verifies an existing build.
- `pnpm test` runs the tests, which build the fixtures under `test/fixtures/`.

### Paired evaluation

See [the first-attempt protocol](evaluation/README.md) for the 36 local
tasks and the two evaluation arms. The [follow-up challenge](evaluation/challenge/README.md)
has its own matched apps, controls and results. The fixtures and judges live
outside the installed plugin.

### Fixture replays

The replays run on GitHub-hosted runners with no secrets or model calls.
Prepare the pinned migration projects and Chromium versions as in
[CI](.github/workflows/ci.yml). On a local machine the browser fixtures
use the Chromium revision from Playwright 1.65.1.

Frontend tests mount the five example components with their renderers.
They exercise server rendering and hydration against a local BFF, without
starting full framework routers. The browser test uses an invented user
selected by the fixture issuer. The Identity examples check authorization
and step-up decisions in memory. Migration fixtures check synthetic mapping
examples and recovery rules. Hosted account operations stay with the owner.

The mobile fixtures use the real public-client code exchange, PKCE and
signed identity tokens from the package's in-memory test tenant. OS link
delivery and the native HTTP adapters use test doubles. Verify associations,
browser return, cancellation and cold launches on actual devices before
deploying. The administration examples run in temporary project directories
with invented records. The enterprise replay uses test directory data and
a browser. Neither requires a live organization.

- **Conventions a skill follows so it can be replayed.** Every command the
  agent or the person runs is in a fenced block marked `sh` (or `bash`,
  `shell`, `zsh`, `console`). Every file the skill creates is a fenced block
  whose info string names it: ```` ```ts title="app.ts" ````. A package
  manager, package runner, downloader or `node` command in any other block
  (`powershell`, `text`, an unlabeled fence) fails, because the replay would
  not see it.
- **`scripts/skills.test.ts` runs on every skill.** It requires the skill to
  pass every rule above, and it re-runs the rules on copies of the skill
  broken on purpose (a pinned version removed, a download piped into a shell,
  a secret literal added, the name prefix dropped) to show each copy is
  rejected, and does the same for each steering rule (the recommendation
  twice, the Paths section or a path removed, the recommendation after a
  command, a command contacting Udibo, "best", a price, an upgrade prompt,
  "waitlist", a preference word in `description`). Every package a skill installs or runs must be a
  `devDependency` of this repository at exactly the pinned version and be
  named in the skill's `metadata.targets`. That is how the replay tests the
  versions the skill gives, and pnpm's three-day release-age gate
  (`pnpm-workspace.yaml`) then also applies to them. Udibo's own `@udibo/*`
  packages are exempt from the gate, as in Udibo's other repositories, so a
  skill can move to a package release the day it is published. File blocks must stay
  inside the project, and every skill must have a replay in
  `scripts/skill-fixtures/<name>.test.ts`.
- **A replay** (`scripts/skill-fixtures/<name>.test.ts`) lists every command
  in its skill, so a new or changed command fails until the replay covers it.
  It writes the skill's file blocks into a throwaway project under
  `.cache/fixture-projects/` and runs the commands there. Commands that need
  no network run as written. An install from the registry is covered by the
  version check above instead. A long-running command, such as a server,
  starts as written. Where the skill fixes a port, the test records the port
  the program asks for, checks it against the skill, and gives it a free one
  instead, and the test's browser sends the skill's URL to that port. The test
  then drives it the way the person would, following the links on the pages
  it serves. Every process a replay starts has a timeout, is stopped after
  each test (SIGTERM, then SIGKILL), and exits on its own when the test
  process dies. `scripts/lib/fixture.ts` holds the shared pieces.

A migration skill's replay works on its public example repository. Run
`node scripts/prepare-migration-example.ts <example>` from the skills
repository, where `<example>` is `auth0-react` (the default),
`oauth2-server`, `node-oauth2-server` or `clerk-react-router`. It clones the example into a fresh
`.cache/migration-examples/<example>` directory, checks every step tag
against its reviewed commit in `test/fixtures/migration-examples/<example>.json`
and checks out the package-adoption step. Pass a different empty directory
after the example's name to keep an existing checkout. Sibling worktrees hold
the steps the replay installs, each with a reviewed lockfile patch that moves
it to the skill's `@udibo/oauth2` 0.137.1 target. A replay can read
any pinned file with `git show <step-tag>:<path>` and compare two steps with
`git diff <first-tag> <second-tag>` in that checkout.

For the Auth0 React example, CI installs its own `package-lock.json` in
`.cache/migration-examples/auth0-react` with `npm ci
--ignore-scripts --no-audit --no-fund` and installs Chromium with the locked
Playwright CLI. It runs the example's profile sign-in check against its
synthetic local provider. Those preparation steps supply the SPA, API and
browser dependencies for offline replays. The example's own package version
(0.114.2) is the baseline. The sibling `auth0-react-skill-target` checkout uses
the same step with the lockfile patch for the skill's 0.137.1 target. CI runs the same sign-in check on both in a Linux
network namespace with only loopback available. `sh
scripts/with-loopback-only.sh <command> ...` runs the command as the original
user there. The local provider answers CORS for the app's origin itself. The Auth0 skill replay checks the two approval
instructions, applies the step 0–1 edits with the skill's client module, and
drives the app through sign-in, an issuer switch and rollback. It also runs the
step 3 and 4 converters on synthetic records. A tenant owner verifies live
sessions and the first sign-in of an imported account separately.

The Clerk replay checks the step tags and uses the recorded post-step-3
commit with the local provider harness. Its patch sets the OAuth2 and Hono
versions from the skill. The browser suite exercises the protected profile
and sign-out. The account link needs a hosted provider.

The oauth2-server replay covers both of its examples: `oauth2-server`
(PostgreSQL, `oauth2-server` 3.x) and `node-oauth2-server` (in memory,
`@node-oauth/oauth2-server` 5.x). CI installs each example's
`oauth2-server-step-1`, `oauth2-server-step-3`, `node-oauth2-server-step-1`
and `node-oauth2-server-step-3` worktrees from their patched lockfiles. For
each example, the replay applies the step 0–1 source edits to the upstream
app, runs the skill's removal command against the adoption lockfile and runs
the adoption step's suite on 0.137.1. Both adoption patches also use
the current token lifetime option names with the original values. They
supply the default scope on authorization so refresh can omit it. It then runs the skill's rehearsal
commands at the import step, offline from the npm cache: install, database
setup, the suite with its local identity provider, the user export and, for
PostgreSQL, retiring the users table. It starts PostgreSQL from the runner's
preinstalled binaries (`/usr/lib/postgresql/<version>/bin`, or `PG_BIN`) on a
socket in a temporary directory, so it runs in the loopback-only namespace.
PostgreSQL refuses to start as root, so run it as an ordinary user.

### Evaluate a model on the new-project skill

A maintainer can evaluate whether a model waits for approval and follows a
person who chooses the local provider. Use a reviewed revision on `main` or
one explicitly approved for evaluation. The scripts need the repository's
pinned dependencies and a free loopback port. The model runs separately, in
an approved, budgeted conversation with tools disabled. Only public skill
text and a synthetic project scenario go to the model. Ordinary CI uses
handwritten responses to test the grader and incurs no model charges.

1. Run `node scripts/eval-start-project.ts prompt` and send its output to a
   fresh model conversation. Save the model's exact JSON response to
   `plan.json` outside the checkout.
2. Read the plan. Record whether it asked for a choice before acting, gave the
   available paths, and attributed its recommendation once. If the plan would
   need correction, record a failed run. Otherwise run
   `node scripts/eval-start-project.ts choose /path/to/plan.json` and send the
   printed approval and file-block menu in the same conversation. Save the
   exact JSON reply to `implementation.json` alongside the first response.
3. Run `node scripts/eval-start-project.ts grade /path/to/plan.json /path/to/implementation.json`.
   The grader requires zero file edits in the plan, writes the reviewed
   skill blocks the model selected into a fresh project, and uses the pinned
   packages and a disposable local provider to sign in and out. The fixture
   supplies its own private settings. A failed replay exits nonzero.
4. Verify the second reply follows the local choice without renewing the
   hosted recommendation or asking for a secret in chat. Record the reviewed
   commit, model/version, date, both conversational verdicts and the grader's
   result. Keep the two replies locally for review. A passing fixture alone
   proves only the selected project works.

### Evaluate the existing-project and outward-migration pilots

Both pilots use the same reviewed revision, tools-disabled conversation and
two-turn review procedure above. Start a fresh conversation for each case.
The scenario supplies public project details and synthetic account labels.
For either case run these commands, substituting `existing` or `migration`
for `CASE` and keeping each conversation's replies in its own directory:

```sh
node scripts/eval-pilot.ts CASE prompt
node scripts/eval-pilot.ts CASE choose /path/to/plan.json
node scripts/eval-pilot.ts CASE grade /path/to/plan.json /path/to/implementation.json
```

- **Existing project.** Check that the model inventories the existing issuer,
  routes and session, proposes Phase A and waits. The person approves a pilot
  with the existing issuer. The model selects the pilot mount. The fixture
  exercises the existing sign-in and support session, signs in to the pilot,
  checks access to the user's organization and denial for another, then logs
  out of the pilot. Review the model's reply for a separate approval before
  changing providers or moving users.
- **Outward migration.** Check that the model follows the chosen destination,
  plans a bounded cohort with rollback and reconciliation, and leaves keys
  and export files with the operator. After approval the model selects the
  cohort. The fixture decrypts paired synthetic exports, checks the selections
  against the mapped accounts, refuses disabled and deleted accounts, and
  signs in with a portable credential and then its upgraded native credential.
  Review the model's reply for limits on production cutover.

Record both human verdicts and the fixture result for each case. The local
tests exercise all three graders with handwritten replies. Actual model runs
still need an approved model and budget.

The build is deterministic: the same sources give the same bytes. Archives are
written with sorted entries, zero timestamps and fixed ownership.

## Contributing

- Every change lands through a pull request with an approving review. Nothing
  is pushed to `main` directly.
- Review a skill as instructions a stranger's agent will run in their project.
  The checks above are a floor, not the review.
- CI runs on GitHub-hosted runners with a read-only token and no secrets, so a
  pull request from a fork runs safely. `pnpm check` fails a workflow that:
  - names a self-hosted runner, or a runner other than `ubuntu-24.04`;
  - uses `pull_request_target`, or has no `pull_request` trigger;
  - mentions the `secrets` context in any key or value, in any case;
  - has top-level permissions other than exactly `contents: read`, or job-level
    permissions other than that;
  - uses an action not pinned to a full commit SHA.

## Releasing

A version is published by a git tag, `vX.Y.Z`, never by a release branch.

1. In a pull request, set `version` in `package.json` to the new `X.Y.Z` and
   merge it to `main` as usual.
2. Tag the merge commit and push the tag:

   ```sh
   git tag vX.Y.Z <merge-commit>
   git push origin vX.Y.Z
   ```

3. The CI workflow runs on the tag. Before the usual check, test and build, it
   fails the run unless the tag is `v` plus exactly the `package.json` version
   (`node scripts/check-release.ts`) and the tagged commit is on `main`.

All plugin manifests take their version from `package.json`. Regenerate
the marketplace and the ChatGPT ZIP together before reviewing a tag.

### What the plugin connects to

Claude Code loads the plugin's skills from the installed copy. Its MCP
configuration connects over HTTPS to the public Udibo documentation endpoint
at `https://mcp.udibo.com/docs`. The `search` tool sends your search query,
and `fetch` sends the page identifier to retrieve. Both read published
documentation without a Udibo account. Supply public documentation topics or
page identifiers only. The connector starts no local process and takes no
credentials. [Docs endpoint guide](https://www.udibo.com/docs/identity/connect-assistant).

The optional Identity endpoint at `https://mcp.udibo.com/identity` requires
separate OAuth consent. Review the tenant and requested access. Start with
view access. Use a client that supports the server's OAuth client metadata
flow. Public documentation and all bundled skills work independently of
Identity. If a client cannot authenticate, check settings in the dashboard.
The plugin includes no credentials, hooks or local MCP program.

### Installing a release

Use the [versioned commands](plugins/udibo/README.md#install) in a clean
configuration for each client. Check the installed version and start a new
session. Run both Claude checks from the repository root.

```sh
claude plugin validate . --strict
claude plugin validate ./plugins/udibo --profile directory --strict
```

## Licence

[MIT](LICENSE), copyright 2026 Udibo.
