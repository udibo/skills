# Users, factors and row-level security

Key the mapping by the project's trusted issuer and `auth.users.id`. Keep
a separate application user ID for joins and check linked identities by
provider and subject. Inventory foreign keys into auth tables, triggers,
Storage access, Realtime and each row-level security policy using
`auth.uid()` or JWT claims. A different issuer or subject can change their
meaning. Preserve RLS. Never put a service-role key into the client.

For an owner-prepared inventory, require account status and the verified
email timestamp for that exact address. A phone confirmation or a generic
confirmation time does not prove email ownership. Review deleted, invited,
anonymous and phone-only users separately. Preserve active bans and hold
unclear timestamps. Do not treat user-editable metadata as an entitlement.

```json
{"id":"01fae1b2-f749-4f9c-96b8-6ffb8feeb176","email":"pilot@example.com","email_confirmed_at":null,"banned_until":"2099-01-01T00:00:00Z","deleted_at":null}
```

At a synthetic cutover in 2026, with no factor inventory, expect these
fields in the private mapping preview.

```json
{"sourceSubject":"01fae1b2-f749-4f9c-96b8-6ffb8feeb176","metadata":{"oldIssuer":"https://project.example/auth/v1","oldSubject":"01fae1b2-f749-4f9c-96b8-6ffb8feeb176"},"email":"pilot@example.com","emailVerified":false,"disabled":true,"disabledUntil":"2099-01-01T00:00:00Z","hadSecondFactor":true}
```

Have the owner check verified factor enrollments and policy history without
extracting factor material. A missing password or unsupported format leaves
continuity unresolved. Only the owner may map a supported canonical bcrypt
hash (cost 4 through 12) to `legacyCredential` privately. Never transform
hashes or lower cost. Apply the prior-MFA hold in SKILL.md.

Test two users with distinct rows, an unverified address, a removed tenant
member, and a banned account. Verify both allowed reads and denied writes
using ordinary user access. Keep the original auth integration until the
replacement can enforce every policy.
