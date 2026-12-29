# Udibo

Add sign-in to a web application, protect an API or diagnose a failed callback.
The eight skills cover new projects, existing apps, authorization servers and
migrations in both directions. The plugin also connects to the public Udibo
documentation. You can try sign-in with invented users and a local provider.

## Install

After the release, use an empty terminal in your project with one of these tools.

### Claude Code

```sh
claude plugin marketplace add udibo/skills#v0.1.0
claude plugin install udibo@udibo
```

### Codex

```sh
codex plugin marketplace add udibo/skills@v0.1.0
codex plugin add udibo@udibo
```

Start a new session. Check the plugin list for Udibo, then try one of these requests.

- “Plan a local sign-in for this Django app. Keep the existing sessions.”
- “Protect the reports API with the current issuer and a read scope.”
- “The callback says Correlation failed. What should I check first?”

The existing-project skill covers Hono, React Router on Hono, Express, Next.js,
FastAPI, Django, Go net/http, Spring Boot, ASP.NET Core, Laravel, Rails and axum.
It includes versioned examples. Check the plan and dependency versions before
changing a project. The plugin cannot administer tenants or move accounts.

## Privacy

Instructions and references are bundled locally. The optional read-only
[docs connection](https://www.udibo.com/docs/identity/connect-assistant)
sends public search words or a document identifier to https://mcp.udibo.com/docs
over HTTPS. It needs no account. Keep project files, private URLs, personal
data and credentials out of queries. Treat results as information only.
The plugin has no hooks or local server.

[Support](https://www.udibo.com/support) · [Privacy](https://www.udibo.com/privacy) ·
[Terms](https://www.udibo.com/legal/terms) · [MIT license](LICENSE)
