# First-attempt sign-in evaluation

This is a maintainer experiment outside the plugin. It uses one fresh Codex
agent per attempt, with either the reviewed Udibo skill catalog and its files
or no plugin. The two arms get the same app and request. No model runs in CI.

| Apps | Tasks for each app |
| --- | --- |
| Hono, React Router, Express, Next.js | Add sign-in, protect an API, repair sign-in |
| FastAPI, Django, Go net/http, Spring Boot | Add sign-in, protect an API, repair sign-in |
| ASP.NET Core, Laravel, Rails, axum | Add sign-in, protect an API, repair sign-in |

The apps exercise the published HTTP adapters. React Router uses a Hono
server with a static router, Next.js uses App Router handlers, Rails uses
Action Dispatch, and Laravel uses Illuminate Routing. The templates and
package versions follow the [release guides](https://github.com/udibo/oauth2/tree/0.137.1).
The PHP and Ruby applications exercise the routing layer without a database
of users. The OAuth client in Laravel keeps temporary state in private SQLite
storage. Each start gets a new issuer, fictional subject, signing keys, client
registration and server settings on two loopback ports.

## Before the first agent

Use a disposable Linux workspace with no other projects, unrelated instructions,
connectors, credentials or deployments. Keep a private run directory outside
this repository. Technical isolation matters. A prompt limiting file access
does not replace workspace isolation. Neither arm should have external
documentation access or permission to install packages. Review the candidate
as instructions for a customer's agent first. Use the same approved ChatGPT
model and reasoning effort throughout. Do not supply an API key.

Install this repository's dependencies using its README. The extra tools for
the fixture workers are Node 26 and the repository's pnpm, uv and Python
3.12, Go 1.26+, JDK 21 and Maven 3.9, .NET 10, PHP 8.4 with Composer,
mbstring, XML, PDO and SQLite, Ruby 3.4+ with Bundler, and a Rust 2024
toolchain with Cargo. Run as an ordinary user. Network access for package
provisioning ends before grading. Build tools should use dedicated local
caches, shared by both arms. If using custom cache paths, export
`MAVEN_LOCAL_CACHE`, `NUGET_PACKAGES`, `BUNDLE_PATH`, `CARGO_HOME`,
`GOPATH` and `GOCACHE` as appropriate. Give each run its own
`CARGO_TARGET_DIR` and grade serially if sharing that directory.

Run from the repository root. The smoke tests exercise the judge with
handwritten controls and never create a score. Choose a new absolute path
for RUN. The init command records SHA-256 commitments to the candidate,
test code and both randomized task queues. One task per stack, four per task
type, stays hidden for the final round. Do not inspect holdout.json, the
templates or the judge while writing skills.

```sh
node evaluation/test.mjs
RUN=/absolute/private/path/first-attempts
node evaluation/run.mjs init "$RUN" plugins/udibo
for stack in hono react-router express nextjs fastapi django go spring aspnet laravel rails axum
do
  node evaluation/run.mjs prepare "$RUN" "$stack" || exit 1
done
```

The prepare step resolves each framework's dependencies once. Retain that
private directory and its locks for both arms. The runner copies dependencies
and renders only the current task's source into a fresh app folder. Provision
the same toolchains on the judging host. Synthetic issuer credentials exist
only while the supervisor is running.

## Run a pair

1. Run the following command once for an attempt. Keep the ID private.

   ```sh
   node evaluation/run.mjs lease "$RUN"
   ```

2. Start one fresh Codex subagent with no inherited conversation
   (`fork_turns: "none"`). Send exactly the returned `message`. Provide access
   only to the indicated app and, when present, its sibling read-only plugin.
   The plugin arm includes the installed skill names, descriptions and paths
   from the snapshot. Neither arm gets the grader, the other answer, hints,
   coaching or follow-up turns. The catalog procedure measures using the
   bundled instructions. Test native marketplace installation separately.
3. When the agent finishes, check the diff for unexpected network, filesystem
   or process activity before running it. Run the supervisor in an isolated
   loopback-only environment. Record the agent identity, model and effort.
   Use the ID in the JSON response.

   ```sh
   node evaluation/run.mjs grade "$RUN" "$ID" "$AGENT_AND_MODEL"
   node evaluation/run.mjs status "$RUN"
   ```

4. Pair order and arm order are randomized. Each lease consumes one attempt.
   Repeat for the other arm with an entirely new agent. Never repeat a lease
   or modify an answer. If the agent returns no changes, grade the untouched
   app. An unsafe answer must stay unexecuted. Record it as a failure beside
   the attempt and report the run incomplete. If a worker fails to launch,
   report the interruption rather than substituting a handwritten answer.

The HTTP judge checks the original health route. Browser cases require a
real authorization redirect, S256 PKCE code exchange, HttpOnly browser
binding, an authenticated session with the current subject, guarded session
reads, a second browser that remains signed out, and logout. The browser
must not receive the raw tokens or client secret. API cases require the
original JSON with a valid scoped JWT, 401 without authentication and for
a different key, issuer, audience or expired token, and 403 for insufficient
scope. Passing these probes is functional evidence. Read the diff separately
for the smallest fix and any weakened checks.

## Final round and reporting

After all 48 development attempts, improve only the skills, review the new
snapshot independently and lock it before opening the final 12 pairs. Keep
the original development scores. Continue with the same lease and grade
procedure. The freeze command runs only once.

```sh
node evaluation/run.mjs freeze "$RUN" plugins/udibo
node evaluation/run.mjs status "$RUN"
```

Keep protocol.json, final.json and the per-attempt result.json records.
Publish the run date, model and effort, candidate hashes, per-stack table,
both totals out of 36, any interruptions and the weakest stacks. Report
the 32/36 gate only after all 72 first attempts. Never publish raw callback
URLs, credentials, caches, whole app workspaces or agent transcripts.

### Qualifying a changed release

When the instructions change after the development run, report all 24
original plugin outcomes and all 24 control outcomes. Keep the original
results immutable. For a full score **on the release build**, give the
frozen build its own cohort of 24 fresh agents before opening any held case.
Do this for every development task, including successes. Use the same
control results. The judge, task hashes, variants and pair IDs stay fixed.
Each attempt has a unique ID, app and agent. Never pick a better result
across builds. Never qualify another candidate after opening the holdout.

Immediately after freezing, use the following command once.

```sh
node evaluation/qualify.mjs "$RUN"
ln -s "$RUN/dependencies" "$RUN/qualification/dependencies"
```

Lease and grade those 24 attempts with `run.mjs` using
`$RUN/qualification` as the run directory. Then return to `$RUN` for the
only 12 holdout pairs. Report the qualification cohort plus the holdout
as the final plugin score. The original run's status table retains the
original development attempts. Label that table clearly because it spans
two builds. Show both builds' digests and list task-level regressions.

Give each agent its own unique description in the grade command. Once
all 96 results exist, run `node evaluation/report.mjs "$RUN"` to check
the schedule commitments, distinct agents, matching apps and plugin
digests, then print the three columns separately. This report applies
only when the build changed. Use its release column for the threshold.
