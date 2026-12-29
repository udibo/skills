# Keep one organization's records inside it

Separate the tenant that owns the application from the organization whose
records are in view. An invitation, email domain, organization slug, URL
or client ID alone never grants access.

1. Resolve the chosen workspace to an ID on the server. Use `organization`
   on authorization for a chosen organization. Use `organization_id` with
   its ID only on a refresh grant when switching. A switch must complete
   before rendering the new workspace. Discard prior cached data and key
   caches by issuer, subject and organization. Never reuse the first team's
   permissions or fall back to it after a failed switch.
2. Verify the access token for the API, including issuer, audience, expiry
   and scope. For opaque tokens use authorized introspection and require
   active status. Read `org_id` and `org_roles` from that trusted result or
   a verified JWT access token. The ID token omits roles and cannot
   authorize the API. For a server session bind UserInfo to the verified
   subject before using it. Recheck current membership and permissions for
   sensitive operations. Require fresh sign-in on `step_up_required`.
3. Match route, membership and resource organization. Constrain every
   query by the authorized organization, including counts, joins, writes
   and background jobs. Deny missing context. Check app permissions in
   addition to built-in membership tiers. Never assume managers inherit
   every application role.

Example server guard for an app with a custom billing role. Call only
after token, scope, subject and live membership checks. Supply the
workspace from the request and the record's owner from trusted storage.

```js
function canBill(claims, workspace, owner) {
  return typeof workspace === "string" && workspace.length > 0 &&
    claims.org_id === workspace && owner === workspace &&
    Array.isArray(claims.org_roles) && claims.org_roles.includes("billing");
}
```

Test a billing member of North with ordinary access to South. A North bill
works only in North. South bills, personal context, a stale membership,
a pending invitation and a role-free response must fail. Use 401 for
missing or invalid credentials and 403 for insufficient permission.

## One invitation

Apply SKILL.md first. With approved read access use `listOrganizations`
and `getOrganization` to confirm the ID. Check only the necessary page of
`listOrganizationInvitations` or `listOrganizationMembers` to avoid a
duplicate. Use `listOrganizationRoles` to distinguish custom app roles.
For a specifically approved member offer and email, use
`createOrganizationInvitation` with `organizationId` and `email` only.
It requires access-change and outbound-send approval. The dashboard
review must match the recipient and organization. `offerRecorded` proves
neither delivery nor acceptance. Never repeat an uncertain send or elevate
a member to work around it. The owner can withdraw a pending invitation.
