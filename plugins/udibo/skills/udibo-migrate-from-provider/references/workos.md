# AuthKit users and the password file

Key the mapping by the environment and the WorkOS user ID. The app may also
store its own ID as `external_id`. Inventory AuthKit sessions, organization
memberships and roles, directory sync, and calls that verify a WorkOS access
token. Customers' single sign-on connections are a separate project: each one
needs a new setup with that customer before its people can switch.

The owner can ask WorkOS support for a CSV with each email, its hash and two names. The file says nothing about verified addresses, factors or user
IDs. Never import it on its own, and never match it by email alone: an address
can belong to someone else by the time the file is used.

```json
{"object":"user","id":"user_17","email":"pilot@example.com","email_verified":false,"first_name":"Pat","last_name":null,"external_id":"app-9","metadata":{}}
```

With one enrolled factor and a GitHub identity, whose API name is `GithubOAuth`,
expect these fields in the private mapping preview.

```json
{"sourceSubject":"user_17","email":"pilot@example.com","emailVerified":false,"firstName":"Pat","hadSecondFactor":true,"identities":[{"provider":"github","subject":"4401"}],"metadata":{"workos":{"id":"user_17","externalId":"app-9"}}}
```

For the real import the owner follows
[WorkOS exports](https://www.udibo.com/docs/identity/user-import#workos-exports).
They ask WorkOS for the file, note when they asked, run the guide's script with
their own API key and choose the file it writes in the dashboard. Never ask for
the key, either file or a hash. Ask only for the counts the script prints.

The script gives a password only to a user with the same address and name who
existed when the owner asked for the file. It keeps bcrypt, Argon2 and PBKDF2
hashes as WorkOS stores them, and Google, GitHub and Apple links. Formats WorkOS
wrapped in bcrypt, and its scrypt, cannot be checked here. Plan those people with
the ones who have no password.

WorkOS lists only the authenticator apps people have now. Have the owner mark
`hadSecondFactor` true for anyone who used SMS codes or a passkey as a second
step, or who removed an app. Restrictions set in Radar are not in the file, so
list those people and mark them `disabled: true`.

People who sign in through a customer's single sign-on are users too. Decide with
the owner whether to remove their records, because an imported account can also
sign in by email, outside that company's control. The old user ID is kept in
`metadata.workos.id`, so match your own records on that instead of the two
`metadata.old` fields in SKILL.md.

Test a user with a password, one with a factor, one from a customer's single
sign-on and one blocked in Radar. Keep the WorkOS environment until every
customer connection has moved and the rollback period ends.
