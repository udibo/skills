# Build a tenant-bound customer admin portal

Start with a single read-only task. An authorized customer administrator
can check whether the selected organization has outstanding email
invitations. The portal sends back one boolean. Neither invitees' details
nor the tenant credential reach the browser.

## Route one workspace

Mount a same-origin GET at your **app's** `/account/review/{org}` behind
the existing session middleware. The example requires the app's secure
cookie session and `X-CSRF: 1`. Preserve additional safeguards, keep
credentialed cross-origin access closed and protect against framing.
Pass the decoded workspace ID as `org`. Bind the following on the server.

- `actor` comes from the verified session. Bind tenant, issuer, subject,
  selected organization, original directory binding and revision at login and the
  person's tenant access token to that session. Resolve the app's separate
  review permission on each request. Check session expiry, sign-in
  requirements and freshness of authentication before entering the route.
  Never spread request data into this object.
- `readRecord()` must read the [current directory record](directory.md)
  for that exact tenant, connection, workspace and person. A missing or
  ambiguous binding denies access. Recheck session revocation and permission
  on the second read. Return no record if they no longer hold.
- `origin` is the tenant's configured HTTPS origin, without a trailing
  slash. Use the person's token for that tenant's own APIs. A token
  audience-bound to a separate protected resource cannot be forwarded.
  Use no machine or tenant administrator credential. A customer admin
  cannot see every organization in the tenant.

## Tenant membership and invitations

On the tenant host, `GET /api/memberships` lists the caller's accepted
memberships. Read pages using `cursor`. Require an exact organization
match and a direct `owner` or `admin` tier. If `step_up_required` appears,
stop and require sign-in satisfying that organization's policy. With
Udibo Identity the tenant host checks membership again on its own
invitation route. No management scope substitutes for that check.

```js title="server/portal.mjs"
import { canReview } from "./directory.mjs";

export async function review(req, org, { actor, origin, readRecord, send = fetch }) {
  const headers = { "Cache-Control": "private, no-store" };
  const deny = status => new Response(null, { status, headers });
  if (req.method !== "GET") return deny(405);
  if (!actor || !actor.tenantBearer) return deny(401);
  if (req.headers.get("X-CSRF") !== "1" || typeof org !== "string" ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(org)) return deny(403);
  try {
    if (origin !== actor.issuer || new URL(origin).origin !== origin ||
        !origin.startsWith("https://") || !canReview(await readRecord(), actor, org)) {
      return deny(403);
    }
    const signal = AbortSignal.timeout(5000);
    async function get(path) {
      const r = await send(new URL(path, origin), {
        headers: { Authorization: "Bearer " + actor.tenantBearer },
        redirect: "error", cache: "no-store", signal,
      });
      if (r.status === 401) return 401;
      if (r.status === 403 || r.status === 404) return 403;
      if (r.status !== 200 || !/^application\/json(?:;|$)/i.test(r.headers.get("content-type") ?? "")) {
        throw new Error("Unavailable");
      }
      const value = await r.json();
      if (!value || typeof value !== "object") throw new Error("Invalid response");
      return value;
    }
    const seen = new Set();
    let cursor = null, membership;
    do {
      if (seen.has(cursor) || seen.size >= 10) return deny(503);
      seen.add(cursor);
      const suffix = cursor ? "?cursor=" + encodeURIComponent(cursor) : "";
      const page = await get("/api/memberships" + suffix);
      if (typeof page === "number") return deny(page);
      if (!Array.isArray(page.memberships)) return deny(503);
      for (const item of page.memberships) {
        if (item.org_id !== org) continue;
        if (membership) return deny(403);
        membership = item;
      }
      cursor = page.cursor;
      if (cursor !== null && (typeof cursor !== "string" || !cursor)) return deny(503);
    } while (cursor !== null);
    if (!membership || membership.step_up_required !== undefined ||
        !Array.isArray(membership.roles) ||
        !membership.roles.some(role => role === "owner" || role === "admin")) return deny(403);

    const page = await get("/api/organizations/" + org + "/invitations?status=outstanding&limit=1");
    if (typeof page === "number") return deny(page);
    if (!Array.isArray(page.data) || page.data.length > 1 ||
        page.data.some(item => item.organizationId !== org)) return deny(503);
    if (!canReview(await readRecord(), actor, org)) return deny(403);
    return Response.json({ outstanding: page.data.length === 1 }, { headers });
  } catch {
    return deny(503);
  }
}
```

The ten-page cap is a local bound. Size it for your app. Never infer
access from partial results. This query concerns invitations to addresses
without a verified account. A pending role offer to an existing account
lives under members. Neither offer grants access.

## Review and withdraw one mistaken invitation

Keep this capability off until the person approves it. The widget can
open your app's private **Review invitations** page. Serve that page
only after the same live checks as above, plus a separate application
permission for invitation review. Require fresh assurance. For a signed-in
customer administrator, offer this workflow. Never carry it out as an agent.

1. On the server, list outstanding invitations for the selected workspace
   with the same tenant-host GET, `status=outstanding` and `limit=20`.
   To page forward while `hasMore` is true, pass `cursors.next` as
   `cursor`. Preserve filters and sort. Reject repeated or missing cursors
   and mismatched organization IDs. Show only what the administrator
   needs on this private page. Keep recipient details out of the widget,
   URLs, logs and chat.
2. Let the administrator choose **Withdraw** on one member invitation.
   Show the exact organization, recipient, role and expiry. Explain that
   the old link will stop working. Already sent email cannot be recalled.
   Replacing the invitation needs a separately approved new offer and
   may send new mail. Leave elevated roles to a separate review.
3. Store the reviewed values server-side with the action, actor, session
   and a short expiry. Require **Confirm withdrawal** through an
   authenticated same-origin POST with an exact Origin check and CSRF
   protection. Consume a one-use confirmation atomically. Do not accept
   an object supplied by the browser as evidence. Recheck the person's
   authority, directory, session and current invitation by ID. Stop for
   any mismatch or an incomplete read.

This additional server function computes only a proposed path after
those checks. It makes no request. Pass server time in milliseconds and
the consumed confirmation record, or null on cancellation.

```js title="server/withdrawal.mjs"
import { canReview } from "./directory.mjs";

export function withdrawalTarget(actor, record, membership, confirmed, current, now) {
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  if (!confirmed || !current || confirmed.action !== "withdraw" ||
      !Number.isSafeInteger(now) || !Number.isSafeInteger(confirmed.until) ||
      now >= confirmed.until || !canReview(record, actor, confirmed.org) ||
      actor.withdrawAllowed !== true || actor.assuranceFresh !== true ||
      !actor.sessionId || actor.sessionId !== confirmed.sessionId ||
      actor.tenant !== confirmed.tenant || actor.issuer !== confirmed.issuer ||
      actor.sub !== confirmed.sub || membership?.org_id !== actor.org ||
      membership.step_up_required !== undefined || !Array.isArray(membership.roles) ||
      !membership.roles.some(role => role === "admin" || role === "owner")) return null;
  if (typeof current.id !== "string" || !uuid.test(current.id) || !uuid.test(actor.org) ||
      current.organizationId !== actor.org || current.role !== "member" ||
      typeof current.email !== "string" || !current.email ||
      current.acceptedAt !== null || current.deletedAt !== null ||
      !(Date.parse(current.expiresAt) > now) ||
      !["id", "email", "role", "expiresAt", "updatedAt"].every(k =>
        typeof current[k] === "string" && current[k] === confirmed[k])) return null;
  return "/api/organizations/" + actor.org + "/invitations/" + current.id;
}
```

The actual tenant operation is a DELETE to that exact path, without a
body, under the same person's authority. It belongs exclusively to the
confirmed human flow. A 204 confirms withdrawal. On 401, 403, 404 or
an uncertain result, stop, refresh the authorized view and reconcile.
If acceptance won the race, never remove the accepted membership.
A pending offer for an existing verified account is a different record
under `offers/{userId}/{role}`. Never substitute that operation.

## Expand deliberately

- For SSO setup, offer a checklist of the selected organization, domain
  verification, administrator, draft revision and test status. Use
  `udibo-manage-identity` for the human handoff. Do not embed a setup URL,
  perform domain changes, or activate a draft from this page.
- For a new action, check current permission and fresh assurance again
  on the server. Require origin and CSRF checks, an explicit preview,
  affected workspace and recipient, confirmation and an audit receipt.
  Do not replay uncertain writes. Never expose an arbitrary upstream
  method, path or redirect target to the browser.
- Rehearse owner, admin, member, freshly demoted admin, step-up, failed
  membership page, cross-organization ID and unavailable directory.
  Observe only stage, time, status and local reference. Stop on a
  mismatch and disable the panel without weakening access checks.
