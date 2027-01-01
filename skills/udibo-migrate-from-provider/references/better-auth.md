# Users in your own database

Better Auth is a library inside the app, so the owner already holds the user
table, the hashes and the sign-in pages. There is no vendor to ask and the
provider's code is deleted at the end. Key the mapping by `user.id`. Find every
application table that refers to it, every call that reads the session, and
checks on `role`. Inventory the plugins in use: admin, two-factor, username,
organization, passkey, phone number and anonymous each keep data the move must
carry, hold or leave behind.

For an owner-prepared inventory, read bans and the two-factor flag from the user
row. Social links and the password are rows in `account`. A table without the
two-factor column gives no answer about prior MFA, so treat it as unknown.

```json
{"user":{"id":"ba-17","email":"pilot@example.com","emailVerified":false,"role":"admin","banned":true,"banExpires":"2099-01-01T00:00:00Z"},"account":[{"userId":"ba-17","providerId":"github","accountId":"4401"}]}
```

At a synthetic cutover in 2026, with no two-factor column, expect these fields
in the private mapping preview. The role is kept for reference and grants nothing.

```json
{"sourceSubject":"ba-17","email":"pilot@example.com","emailVerified":false,"disabled":true,"disabledUntil":"2099-01-01T00:00:00Z","identities":[{"provider":"github","subject":"4401"}],"metadata":{"betterAuth":{"id":"ba-17","role":"admin"}}}
```

For the real import with Postgres, the owner runs the query in
[Better Auth exports](https://www.udibo.com/docs/identity/user-import#better-auth-exports)
against their own database and chooses the file it writes in the dashboard. Never
ask for the connection string, its password or the file. You may compare the
app's schema files with the query's column names and tell the owner which names to
change. A renamed ban or email column doesn't stop the query, so have the owner
compare the disabled and verified counts in the preview with their own.

The query keeps default scrypt passwords, bans, usernames, the second-factor
answer, and Google, GitHub, Discord and Apple links. A custom `password.hash`
needs its format checked against the guide's list first. Have the owner set `hadSecondFactor` true
for anyone who used a second factor outside the two-factor plugin. Made-up addresses, such
as those a phone number plugin stores, can receive no mail. Count them, and have
the owner remove them from the file. A banned person who is left out can sign up
again with the same address. For another database, the owner's own script writes
the same records.

Bans and factors can change between the first export and the switch. On the first
import the owner fills in **Compare later exports**, which keeps `sourceSubject`.
Just before the switch they run the query again and import that file, at
most 500 people at a time, with the same source directory, the new export time and
**Review changes to existing accounts only**. A tenant can start 10 imports in 24
hours, so review newly blocked people first. That review creates no accounts, so
new people are imported separately, and it does not apply a ban that has an end
date, so the owner disables that person by hand.

The old user ID is kept in `metadata.betterAuth.id`, so match your own records on
that instead of the two `metadata.old` fields in SKILL.md. Move organizations,
members and roles afterwards with [the organizations reference](organizations.md).
Apply the prior-MFA hold in
SKILL.md to everyone whose answer is yes or unknown.

Test a banned user, an unverified address, a social-only user and one with a
second factor. Then check that no page still accepts a Better Auth session, and
keep its tables until the rollback period ends.
