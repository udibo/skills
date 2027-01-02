# Stage Identity on the existing ChatGPT listing

For the first public release, use the version in [package.json](../package.json)
on the reviewed merge on `main` (currently 0.3.0). For ChatGPT, verify the
checksum of the [anonymous docs ZIP](udibo-chatgpt.zip) from that commit and
upload it first. Follow the steps below only for a later, separately approved
Identity update. Only the listing owner signs in, accepts terms, configures
accounts or publishes.

OpenAI allows one connected server and requires an update to keep the
server key. Both ZIPs therefore say `udibo-docs`. Check
the **URL** and **auth** in the comparison. **Publishing the OAuth change is a one-way decision.** OpenAI does not
support changing an OAuth or mixed server back to anonymous access.
The Identity version replaces
ChatGPT's public search and fetch. The public endpoint remains available
independently and in the coding plugin. Both ZIPs use the same neutral skills.

| Choose one | URL | Access |
| --- | --- | --- |
| [Keep docs](udibo-chatgpt.zip) | `https://mcp.udibo.com/docs` | Anonymous search and fetch |
| [Stage Identity](udibo-chatgpt-identity.zip) | `https://mcp.udibo.com/identity` | Separate OAuth consent for one tenant |

## Before staging

1. Recheck [the submission rules](https://developers.openai.com/plugins/deploy/submission#stage-an-mcp-update),
   [OAuth fields](https://developers.openai.com/plugins/build/plugins#authentication-defaults)
   and [app review](https://developers.openai.com/plugins/deploy/app-review).
   Confirm public signup, supported regions, disclosure, domain proof, support
   and reviewer requirements. Stop if a requirement has changed.
2. Reserve an isolated reviewer account and two disposable tenants with
   invented data only. Select an organization-owned tenant that permits
   the client and offers a custom role under **Team access**. If the role
   is unavailable, stop. In that tenant create a public test app named
   **Reports pilot** and a resource named **Reports API**. Record its public
   identifier and permission keys. In that tenant alone, give the reviewer
   `identity.tenant.read` for dashboard access and `identity.applications.read`
   for application details. Give them no access to the other tenant. This
   dashboard role is separate from the single application read scope at
   consent. Keep login details in the vendor's private review fields.
3. Open [Plugins](https://platform.openai.com/plugins) and select the existing
   Udibo listing. Upload the reviewed Identity ZIP as the next version. Under
   **MCP** open **New configuration detected**. Confirm the same key, OAuth
   with CIMD, no embedded secret, resource equal to the Identity URL, and
   endpoints `https://www.udibo.com/api/oauth2/authorize` and
   `https://www.udibo.com/api/oauth2/token`. The package requests only
   `identity:applications:read`, no default scopes and no OIDC. Confirm the
   actual issuer and client callback against discovery. Never add a wildcard.

## Test the staged connection

1. Select **Stage Update**. Under **Staged**, complete any domain check and
   choose **Connect**. Select the test tenant. A client may request additional
   access during discovery. Select **Choose for each area**. Clear every
   permission except **Applications → View**, including preselected ones.
   Hide people's details. Check the final consent
   summary. Revoke and stop on unintended access. Application reads include
   credential IDs and lifecycle dates. Returned data enters ChatGPT.
2. Wait for the staged scan. Open **Findings**. Inspect the actual tools and
   annotations. The requested scope alone does not filter the published
   catalog. With the test grant, the six expected tools are
   `listApplications`, `getApplication`, `getApplicationOverview`,
   `listApplicationSecrets` (identifiers and dates only),
   `listProtectedResources` and `getProtectedResource`. You do not need to
   request credential metadata to check the catalog. Defer publication
   if the connection can make changes, return
   unrelated tenant or personal data, or invoke tools beyond the reviewed
   access. Never broaden the reviewer role to clear a failure.
3. Run the [five positive and three negative cases](review-identity.json).
   Confirm the application, issuer, lifetime, resource identifier and permission
   keys against the test dashboard. No credentials, cross-tenant results or
   SSO changes. Disconnect and verify that private calls need a new grant.
4. For a short demonstration, show the selected sandbox and limited consent,
   find Reports pilot, compare its issuer with the dashboard, read the API
   identifier, decline a cross-tenant request and disconnect. Mask account
   details and exclude the browser address bar, tokens and credentials.
5. Review skill and server changes separately. Wait for **Ready to publish**.
   Only the owner selects **Publish → Publish changes** and verifies the
   selected updates, server URL and eligible tools. Users must reconnect
   after a staged OAuth change. Leave the existing listing live until then.
   Before publishing, use **Discard update** to cancel the staged
   change. After publishing, revoke the connection if needed and contact
   vendor support about an OAuth-compatible correction. The anonymous ZIP
   cannot roll back a published OAuth change.
