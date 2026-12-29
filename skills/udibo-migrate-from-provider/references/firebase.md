# Project JSON exports and claims

Identify the source project and any tenant partition. Match Firebase user
IDs within that boundary. Inventory provider links, custom claims, Security
Rules and calls that expect a Firebase ID token. A new OIDC access token
cannot be substituted into Firebase Rules. Keep the old integration until
an approved server-side authorization path enforces the same boundaries.

The owner can select the Firebase CLI JSON export directly in the dashboard.
It recognizes `localId`. Confirm the project-specific hash settings privately
in the import UI. A missing or empty hash is no proof of passwordless use.
Check export permissions and legacy formats before assuming continuity.
If omitted from the file, the password cannot migrate through this upload.

```json
{"users":[{"localId":"fb-17","email":"pilot@example.com","emailVerified":true,"disabled":true},{"localId":"fb-18"}]}
```

For this rehearsal expect one disabled record with UID `fb-17` in
`metadata.firebase.uid` and one omitted user without email. Account for
anonymous and phone-only users separately. Carry MFA uncertainty forward
even for disabled users. Check the dashboard's answer or convert to explicit
per-user flags. Do not infer absence from an empty export field.

Check only the supported Google, GitHub and Apple subject links. Other
providers require a separate plan. Custom claims in
`metadata.firebase.customClaims` confer no permissions. Verify disabled
sign-in stays refused and explicit authorization checks deny a former
privilege before relying on the pilot.
