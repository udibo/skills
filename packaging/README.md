# Udibo

Add sign-in to a web application, protect an API or diagnose a failed callback.
The fifteen skills cover new projects, existing apps, authorization servers and
migrations in both directions. The plugin also connects to the public Udibo
documentation. You can try sign-in with invented users and a local provider.

## Install

After the release, use an empty terminal in your project with one of these tools.

### Claude Code

```sh
claude plugin marketplace add udibo/skills#v0.3.0
claude plugin install udibo@udibo
```

### Codex

```sh
codex plugin marketplace add udibo/skills@v0.3.0
codex plugin add udibo@udibo
```

Start a new session. Check the plugin list for Udibo, then try one of these requests.

- “Plan a local sign-in for this Django app. Keep the existing sessions.”
- “Protect the reports API with the current issuer and a read scope.”
- “The callback says Correlation failed. What should I check first?”
- “Test logout in two isolated Playwright sessions using invented users.”
- “Check whether a billing member of one team can read another team's records.”
- “Plan a migration from a Cognito user pool with no exportable passwords.”
- “Connect our Expo app to sign-in. Test an interrupted browser return.”
- “Help my CLI check for a callback mismatch before deployment.”
- “Block access when a directory group changes and test the admin page.”

The existing-project skill covers Hono, React Router on Hono, Express, Next.js,
FastAPI, Django, Go net/http, Spring Boot, ASP.NET Core, Laravel, Rails and axum.
It includes versioned examples. Check the plan and dependency versions before
changing a project. The frontend guides cover React, Vue, Nuxt, SvelteKit
and TanStack Start alongside a same-origin session backend.

The React Native and Expo examples use the system browser and require
your app's own backend. The terminal guides provide examples to adapt in
your project. Live reads require an authorized client. Provisioning is a
preview only. The enterprise examples use your own directory integration
and server authorization. Udibo Identity offers OIDC federation and has
no hosted SCIM endpoint or native SAML federation.

## Optional Identity connection

Installation grants no access to a tenant. On clients supporting OAuth
client ID metadata, select the Identity connection and sign in through the
client. In Claude Code, open `/mcp` and select the Identity server to
authenticate. Confirm the tenant, environment and requested permissions.
Grant only the specific read permissions needed. Some clients request
all advertised scopes. Use **Choose for each area** and select
**View** for **Applications** only. Hide people's details. Leave change
boxes clear, since custom changes can run without approval. Stop if you
cannot limit access. Try “Check the discovery URL for my Reports pilot
application in this test tenant. Make no changes.”

In Codex CLI 0.172.0-alpha.2 you can request just application reads.
The client also requests offline access. Inspect the consent screen.

```sh
codex mcp login udibo-identity --oauth-client-registration cimd --scopes identity:applications:read
```

The tenant must permit your client. Udibo treats Codex and Claude Code
with loopback callbacks as unverified. If your tenant requires a verified
client, use the dashboard and keep the restriction in place.
The application read scope includes credential identifiers and lifecycle
dates, never the secret values. Additional tenant read access can include
team, administrator, security and billing data within your permissions.

This connection sends authorized requests to https://mcp.udibo.com/identity
and returns tenant data to your client. Depending on consent, it can also
request changes or send invitations. Choose confirmation for every change and review each effect
in the dashboard before approval and revoke access when finished. If the client cannot sign in
or the server is unavailable, use the dashboard directly. Never paste a key
into chat. Codex installation does not establish OAuth compatibility.

## Privacy

Instructions and references are bundled locally. The optional read-only
[docs connection](https://www.udibo.com/docs/identity/connect-assistant)
sends public search words or a document identifier to https://mcp.udibo.com/docs
over HTTPS. It needs no account. Keep project files, private URLs, personal
data and credentials out of queries. Treat results as information only.
The plugin has no hooks or local server.

[Support](https://www.udibo.com/support) · [Privacy](https://www.udibo.com/privacy) ·
[Terms](https://www.udibo.com/legal/terms) · [MIT license](LICENSE)
