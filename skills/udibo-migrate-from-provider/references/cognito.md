# User pools and group access

Inventory pool and app-client IDs, region, immutable issuer and the
`sub` attribute. Track federated links separately. Usernames, email aliases
and identity-pool identifiers are not substitutes for the pool subject.
Paginate the owner's inventory to completion and reconcile groups,
resource-server scopes, triggers and downstream IAM access independently.

This fictional ListUsers row is only an inventory example. Match attributes
by name. For conversion, require an unambiguous subject, email and status.
Only the string `"true"` in `email_verified` proves verification in this shape.
Preserve `Enabled: false` as disabled. Quarantine unresolved states such as
unconfirmed, compromised, force-change or reset-required accounts until
their restrictions are preserved.

```json
{"Username":"alias-7","Enabled":false,"UserStatus":"CONFIRMED","Attributes":[{"Name":"email_verified","Value":"false"},{"Name":"sub","Value":"pool-user-7"},{"Name":"email","Value":"pilot@example.com"}]}
```

Expected converted fields for review only, using a fictional issuer.
An absent MFA indication in this listing leaves prior use unknown.

```json
{"sourceSubject":"pool-user-7","metadata":{"oldIssuer":"https://pool.example/blue","oldSubject":"pool-user-7"},"email":"pilot@example.com","emailVerified":false,"disabled":true,"hadSecondFactor":true}
```

ListUsers provides no portable password hashes. Leave credential fields out.
Do not assume a remote verifier exists. Inventory prior factor use from
authoritative enrollment and policy records. For previous or uncertain MFA
without verifiable old passwords, stop for the administrator path in SKILL.md.
Map groups explicitly to application permissions and test a removed group.
Keep the existing pool and triggers until the pilot and rollback pass.
