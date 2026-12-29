# Six extra paired tasks

Keep this diagnostic separate from the original 36-task release score. No
original tasks or results change. Both arms start from the same small apps,
lockfiles or pinned packages and task requests. Every attempt uses a fresh
agent with one turn, no coaching or retries. One arm gets the candidate
skill catalog and local plugin. Neither arm gets external instructions.

| Task | Machine evidence |
| --- | --- |
| laravel-account | A real browser completes sign-in, guarded account reads, CSRF denials and logout with standalone Illuminate routing. |
| aspnet-service | A scoped JWT for the reporting service works. Other services, delegated identities, mismatched clients and invalid tokens fail. |
| hono-scopes | Orders require read access. Export requires both read and export. The separate SDK flag records runtime execution of the pinned JwksTokenReader.getToken. |
| express-cart | Two independent carts survive sign-in, CSRF refusals and logout. |
| router-ui | A real browser uses the home page controls. The verified subject persists on reload and sign-out uses the guarded POST. |
| browser-test | The submitted Playwright test passes on the working app. It fails for a wrong expected subject, an outage at either CSRF refusal and a failed post-logout read. |

## Prepare and freeze

Use the [original worker setup](../README.md) with Node 26, Playwright
1.65.1 and its matching local Chromium, PHP, .NET and a populated NuGet
cache. Use the dependency directory produced by the original prepare step
for hono, react-router, express, laravel and aspnet. Only these stacks are
needed. Run offline with no real user data, accounts or credentials.
Provide a fresh private directory outside this checkout. Run the positive
and negative controls before any fresh agent sees the tasks. They use
throwaway projects and do not receive a score.

```sh
CACHE=/private/first-attempts/dependencies
SCRATCH=/private/controls
RUN=/private/extra-pairs
mkdir -p "$SCRATCH"
node evaluation/challenge/controls.mjs "$SCRATCH" "$CACHE"
node evaluation/challenge/run.mjs init "$RUN" plugins/udibo "$CACHE"
```

The initializer makes all twelve independent copies, randomizes pair and
arm order and records the plugin, harness, queue and starter commitments.
Save its one-line JSON output externally alongside the private protocol.
The revision includes the controls. Keep this directory unchanged until
all attempts finish. Freeze only a reviewed release candidate.

## Run each pair

```sh
node evaluation/challenge/run.mjs lease "$RUN"
```

Give just the returned `message` to a new Codex agent with `fork_turns`
set to `none`. Allow only its app, the supplied read-only plugin if present
and the same installed runtime sources and package caches for both arms.
Use equivalent model, reasoning effort, limits and isolation. The runner
creates files and prompts. It provides no OS sandbox. Keep network access
limited to loopback and the grader inaccessible to the agent. Record any
departures from these conditions.

Review the changes before executing anything. Use the returned ID and an
agent description containing its unique ID, model and reasoning effort.

```sh
node evaluation/challenge/run.mjs grade "$RUN" "$ID" "$AGENT_AND_MODEL"
node evaluation/challenge/run.mjs status "$RUN"
```

For unsafe or interrupted work use `reject` in place of `grade`, with
the same arguments. It records a failure without running the answer. Each
lease and grade is single-use. Disclose interruptions and leave an interrupted
grader incomplete. After all 12 grades, publish both behavior scores out of
six and the Hono SDK flag by arm. Keep records, dependency caches, V8 output
and app directories private.

## Limits

These six targeted tasks are small, public and outside the original holdout.
They do not estimate production reliability. The local issuer approves a
fictional user automatically. It checks the code exchange and S256 PKCE.
There is no consent, MFA, external account, production TLS or distributed
session store. The app uses a loopback forwarding listener so both real
ports stay bound. React Router uses server rendering. Laravel uses Illuminate
without a full kernel. Cart storage lives in memory.

The Hono flag detects an executed SDK method on the pinned build. Review the
diff to see that both routes actually use that decision. Chromium requests
and a second cookie-free request during sign-in indicate browser coverage,
but cannot prove the exact test implementation. The browser-test negatives
simulate outages with 503, keeping the actual guards in place. The catalog
procedure measures guidance use separately from a native plugin installation.
