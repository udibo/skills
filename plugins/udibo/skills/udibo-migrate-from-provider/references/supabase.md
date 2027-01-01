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

For the real import the owner runs the query in
[Supabase exports](https://www.udibo.com/docs/identity/user-import#supabase-exports)
against their own project and chooses the file it writes in the dashboard. Never
ask for the connection string, its password or the file. The query keeps
bcrypt and Argon2 hashes, active bans with their end dates, whether each person
had a verified factor, and Google, GitHub, Discord and Apple links. It leaves
out deleted, anonymous, phone-only and single sign-on users. Count them
separately. A banned person who is left out has no account here, so they can
sign up again with the same address.

The old user ID is kept in `metadata.supabase.id`, so match your own records on
that instead of the two `metadata.old` fields above. `sourceSubject` is kept
only if the owner fills in **Compare later exports** on the first import, so the
owner does that if anyone can still be banned before the switch. Just before
the switch, the owner runs the query again and imports that file, at most 500
people at a time, with the same source directory, the new export time and
**Review changes to existing accounts only**. A tenant can start 10 imports in
24 hours, so review the people who are now blocked first. That review creates no
accounts, so the owner imports new people separately. That review does not apply
a ban that has an end date, so the owner disables that person by hand.

Help the owner decide its `emails_checked` answer. Use `yes` only if **Confirm
email** was on for as long as the project has had users and people could sign
in only by email or with those four providers. Otherwise use `no`. With `no`,
someone with a prior factor can arrive unverified and then needs administrator
verification.

Have the owner check verified factor enrollments and policy history without
extracting factor material. A missing password or unsupported format leaves
continuity unresolved. Without the query, only the owner may map a supported
canonical bcrypt hash (cost 4 through 12) to `legacyCredential` privately.
Never transform hashes or lower cost. Apply the prior-MFA hold in SKILL.md.

Test two users with distinct rows, an unverified address, a removed tenant
member, and a banned account. Verify both allowed reads and denied writes
using ordinary user access. Keep the original auth integration until the
replacement can enforce every policy.
