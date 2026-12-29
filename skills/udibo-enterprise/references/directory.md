# Reconcile one directory account

Use a customer's already authenticated, organization-bound provisioning
service. Your app consumes the resulting state. There is no SCIM endpoint
on Udibo Identity. A bulk import is a snapshot, not ongoing provisioning.

## Establish the authority

1. Authenticate the connector through the configured provider's supported
   mechanism. Verify its audience, tenant and permitted organization before
   reading data. For signed deliveries verify the original bytes, freshness
   and replay protections. Derive the connection from the authenticated
   route. Never let a payload choose a connection, callback or fetch URL.
2. If SCIM 2.0 is available at the **existing service**, check its supported
   operations first. Keep the service-assigned User `id` and directory
   `externalId` within that connection. For a create conflict, read back
   and reconcile both identifiers. Stop for missing, reassigned or
   conflicting IDs. The owner must approve a different mapping contract
   if the directory supplies no stable external ID.
3. Bind each pair of identifiers to exactly one verified downstream
   issuer and subject for this workspace. Use unique constraints in both
   directions. Keep new users pending until explicitly bound. Never use a
   display name, group label or email as proof. An accepted membership
   is a separate requirement.
4. Treat changes as a signal to read the **current** User and all
   applicable Group memberships from the approved source. A group
   membership references the service User ID. Reconcile both old and new
   members on a group change or deletion. Complete all pages. Resolve
   nested groups only under an explicit policy. Block on ambiguity.

## Apply a complete snapshot

This server module consumes normalized records inside a transaction.
Serialize reconciliation per identity from read through commit. The
adapter supplies a positive, monotonic integer revision covering both
the user and groups. A SCIM ETag is opaque. If no suitable sequence is
available, use a locked authoritative read and issue a local revision for
each actual change. Never number out-of-order webhook bodies on arrival.

```js title="server/directory.mjs"
const valid = value => typeof value === "string" && value.trim().length > 0;
const ids = ["tenant", "org", "connection", "id", "externalId"];
const identityOf = b => JSON.stringify([...ids.map(k => b[k]), b.issuer, b.sub, b.reviewGroup]);

export function reconcile(binding, snapshot, previous) {
  if (!ids.every(k => valid(binding[k]) && binding[k] === snapshot[k]) ||
      ![binding.issuer, binding.sub, binding.reviewGroup].every(valid)) {
    throw new Error("Unresolved identity");
  }
  const identity = identityOf(binding);
  if (previous && previous.identity !== identity) throw new Error("Mapping changed");
  const { revision, active, groups } = snapshot;
  if (!Number.isSafeInteger(revision) || revision < 1 || typeof active !== "boolean" ||
      !Array.isArray(groups) || !groups.every(valid) || snapshot.complete !== true) {
    throw new Error("Incomplete snapshot");
  }
  const current = [...new Set(groups)].sort();
  if (previous && revision <= previous.revision) {
    if (revision === previous.revision && (active !== previous.active ||
        JSON.stringify(current) !== JSON.stringify(previous.groups))) {
      throw new Error("Conflicting revision");
    }
    return previous;
  }
  return { identity, revision, active, groups: current };
}

export function canReview(record, actor, org) {
  if (!record || record.fresh !== true || !actor || !valid(org)) return false;
  const { binding: b, state } = record;
  if (!b || !state || ![b.tenant, b.org, b.connection, b.id, b.externalId,
      b.issuer, b.sub, b.reviewGroup].every(valid)) return false;
  return state.identity === identityOf(b) && state.identity === actor.loginBinding &&
    b.tenant === actor.tenant && b.org === org && org === actor.org &&
    b.issuer === actor.issuer && b.sub === actor.sub &&
    state.active === true && Number.isSafeInteger(state.revision) && state.revision > 0 &&
    state.revision === actor.loginRevision && Array.isArray(state.groups) &&
    state.groups.includes(b.reviewGroup) && actor.portalPermission === true;
}
```

In durable storage, commit the state, audit record and revocation work
together. Retain a disabled tombstone for a confirmed deletion. A duplicate
or older revision must neither renew freshness nor restore access. Record
a fresh successful source read separately. A missing page, conflicting
revision, inconclusive deletion or failed reconciliation blocks the
affected accounts. Mark them unavailable **even if** the update transaction
rolls back. For a suspension, deny immediately while resolving missing
group data. Periodically compare the full active set to catch lost events.

Compute `fresh` on the server from a healthy connection, absence of a hold
and the last complete authoritative check within an agreed time budget.
At fresh sign-in only, store `state.identity` as `actor.loginBinding` and
`state.revision` as `actor.loginRevision` in the private server session.
Do not send the mapping to the browser. A replacement connection may
reuse a revision number. Invalidate sessions and revoke pending approvals
before remapping or restoring a connection. Never reuse a connection ID.
Recheck current state for requests, API access, background jobs
and exports. Invalidate cached decisions and existing sessions on removal.
A previously issued JWT may remain valid until expiry. Require the current
app gate on every protected path. Reconcile organization-wide jobs and
credential ownership separately with their operator.

## Pilot

Create two synthetic organizations with the same employee number. Transfer
one person, remove the review group and suspend the account. Check the
old session, fresh login and a scheduled report separately. Measure time to
first refused read. Verify no effect on the other organization. For rollback,
pause new grants and keep current denials. Resume only after a complete
comparison and a tested administrator recovery path.
