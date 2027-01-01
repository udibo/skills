# User pools, groups and passwords checked at sign-in

Inventory pool and app-client IDs, region, immutable issuer and the
`sub` attribute. Track federated links separately. Usernames, email aliases
and identity-pool identifiers are not substitutes for the pool subject.
Reconcile groups, resource-server scopes, Lambda triggers and downstream IAM
access independently.

```json
{"Username":"alias-7","Enabled":false,"UserStatus":"CONFIRMED","Attributes":[{"Name":"email_verified","Value":"false"},{"Name":"sub","Value":"pool-user-7"},{"Name":"email","Value":"pilot@example.com"}]}
```

With an authenticator app on the account and one group, expect these fields in the
private mapping preview. Only the string `"true"` in `email_verified` proves
verification.

```json
{"sourceSubject":"pool-user-7","email":"pilot@example.com","emailVerified":false,"username":"alias-7","disabled":true,"hadSecondFactor":true,"remotePassword":{"subject":"pool-user-7","login":"alias-7"},"metadata":{"cognito":{"sub":"pool-user-7","username":"alias-7","groups":["staff"]}}}
```

For the real import the owner follows
[Cognito exports](https://www.udibo.com/docs/identity/user-import#cognito-exports).
They run the guide's script with their own AWS credentials and choose the file it
writes in the dashboard. Where MFA is optional it can add to their Cognito bill, so
say so first. Never ask for AWS credentials, a password or the file. Ask only for
the counts the script prints. It also prints every shared address, which the owner
reads and settles privately.

Cognito exports no password hashes. To keep passwords, the owner hosts the
[password check for Cognito](https://www.udibo.com/docs/identity/password-migration#a-password-check-for-amazon-cognito)
and turns it on before the switch. Review its code, its app client and its two AWS
permissions with them, and test one invented user first. It must stay up, and the
pool with it, until the end date. Without it, nobody in the file can sign in with a
password.

Settle these people with the owner before the import:

- Those the script counts as needing an administrator's help. They used a second
  factor, or the pool requires one, and they have no password to check.
- Those left out because they only came through SAML or OpenID Connect. An imported
  account can also sign in by email, outside that company's control.
- Anyone who used a second factor earlier and removed it. Mark them
  `hadSecondFactor: true`.

The script records groups in `metadata.cognito.groups` and grants nothing. Map them
explicitly to application permissions and test a removed group. Custom attributes
arrive in `userMetadata`, which people can edit, so never read a plan or role there.

The old `sub` is kept in `metadata.cognito.sub`, so match your own records on that
instead of the two `metadata.old` fields in SKILL.md.

Blocks and factors can change between the first export and the switch. On the first
import the owner fills in **Compare later exports**, which keeps `sourceSubject`.
Just before the switch they run the script again and import that file, at
most 500 people at a time, with the same source directory, the new export time and
**Review changes to existing accounts only**. A tenant can start 10 imports in 24
hours, so review newly blocked people first. That review creates no accounts, so
new people are imported separately.

Test a user with a password, one with a factor, one who is disabled and one from
each social provider. Keep the pool and its triggers until the password check has
ended and the rollback period is over.
