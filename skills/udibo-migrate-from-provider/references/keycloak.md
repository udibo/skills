# Realms, password hashes and directory people

Inventory the realm, its clients, issuer URL and redirect URIs. Map the old issuer and
the Keycloak user ID (`sub` in its tokens) to your application's own account ID. Track
identity provider aliases with their type: an alias named `google` can be any
provider. Reconcile groups, realm roles, client roles, user federation and login flows
independently.

```json
{"id":"kc-user-7","username":"alias-7","email":"pilot@example.com","emailVerified":false,"enabled":false,"groups":["/staff"],"realmRoles":["default-roles-pilot","editor"],"credentials":[{"type":"otp"}]}
```

Expect these fields in the private mapping preview.

```json
{"sourceSubject":"kc-user-7","email":"pilot@example.com","emailVerified":false,"username":"alias-7","disabled":true,"hadSecondFactor":true,"identities":[],"metadata":{"keycloak":{"id":"kc-user-7","username":"alias-7","groups":["/staff"],"realmRoles":["editor"]}}}
```

For the real import the owner follows
[Keycloak exports](https://www.udibo.com/docs/identity/user-import#keycloak-exports).
They stop Keycloak, export the realm on their own server, run the guide's script and
choose the file it writes in the dashboard. The export folder holds the realm's private
keys, client secrets and every password hash. Never ask to see it, the script's file or
any line of them. Ask only for the counts the script prints. It also prints every shared
address, which the owner reads and settles privately.

Argon2id, Argon2i and PBKDF2 passwords come across within the import limits, which
Keycloak's defaults meet. The exception is `pbkdf2` (SHA-1) at the 1,300,000 iterations
Keycloak 24 set. Have the owner read the preview's refused passwords before they confirm.

Settle these people with the owner before the import:

- Those the script counts as needing an administrator's help. They used a second factor
  and have no password that can move, or no verified email address. Many realms never
  verify addresses. Have them verify theirs in Keycloak before the export, because
  verifying later doesn't help.
- Those left out because LDAP or another directory controls them, or because they only
  came through a company's provider. An imported account could keep signing in after the
  company removed the person.
- Anyone who used a second factor earlier and removed it. Mark them
  `hadSecondFactor: true`.
- Service accounts, which become machine-to-machine applications, not users.

The script records groups and roles in `metadata.keycloak` and grants nothing. Map them
explicitly to application permissions and test a removed role. Attributes arrive in
`userMetadata`, which people can see and edit, so never read a plan or role there.

Keycloak's own Organizations don't come across. Recreate them in Udibo and agree on each
member's role with the owner.

The old user ID is kept in `metadata.keycloak.id`, so match your own records on that
instead of the two `metadata.old` fields in SKILL.md.

Passwords, blocks and factors can change between the first export and the switch. On the
first import the owner fills in **Compare later exports**, which keeps `sourceSubject`.
Just before the switch they export again, run the script and import that file, at most
500 people at a time, with the same source directory, the new export time and
**Review changes to existing accounts only**. A tenant can start 10 imports in 24 hours,
so review newly blocked people first. That review creates no accounts, so new people are
imported separately.

Test a user with a password, one with a factor, one who is disabled and one from each
social provider. Keep the realm and its database until the rollback period is over.
