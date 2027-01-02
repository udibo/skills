# Changelog

## 0.3.0

First public release candidate. Claude Code and Codex include public docs and
an optional Identity connection. The first ChatGPT submission uses the anonymous
docs ZIP. The Identity ZIP is for a later server update.

- Keep blocked, removed and disabled users out during Auth0 and self-hosted OAuth2 migrations. Check prior removals, late changes, active sessions and outstanding tokens through rollback.
- Add native sign-in guides for React Native and Expo. Pair the system browser with a public client and an app backend that checks the callback, PKCE and signed identity before issuing a session.
- Add project CLI examples for deployment checks, scoped reads, audit summaries and a create-only provisioning preview. Live operations stay with the operator.
- Connect an existing directory to app access, check offboarding and build a tenant-bound admin page and invitation widget. The examples require a directory source and an app backend.
- Import Clerk's own two files and the Supabase query's file in the Udibo dashboard. The Clerk skill no longer uses a converter, which could let someone a company had removed sign in again.
- Move organizations, their members and agreed roles to a hosted tenant after a Clerk, Auth0, WorkOS or Better Auth user import. The person runs both scripts, people are matched by their old user ID, and a second run adds only what is missing.
- Rehearse moves from Better Auth and WorkOS. Passwords come across from Better Auth's own database and from the file WorkOS support sends, and a WorkOS hash never follows a reused email address.
- Rehearse a move from Keycloak with the import guide's script, which keeps passwords and leaves out people an LDAP directory or a company's provider controls.
- Rehearse a move from Amazon Cognito with the import guide's export script. People keep their password through a check at their first sign-in, and disabled people stay blocked.
- Keep the `@udibo/oauth2` 0.137.1 pin, both coding clients and the two alternative ChatGPT packages.

## 0.2.0 (unpublished)

- Connect five frontends to a same-origin session backend and test sign-in with Playwright.
- Check Identity settings with separate consent. Add organization isolation, SSO rollout and MFA step-up guides.
- Rehearse Firebase Auth, Cognito and Supabase Auth migrations. Protect accounts with prior or unknown MFA during recovery.
- Correct Laravel response handling and ASP.NET Core service-token checks. Keep the 0.137.1 package release pinned.
- Keep the anonymous ChatGPT build available and prepare a separately reviewed Identity server update for the same listing.

## 0.1.0 (unpublished)

- Bundle eight skills and the public, read-only documentation connector for Claude Code and Codex.
- Route existing projects to one of twelve local framework references for sign-in and API protection.
- Diagnose sign-in failures by stage, with a specific repair and a check that the original protection still holds.
- Target @udibo/oauth2 0.137.1 across the instructions and six migration replay patches.
- Include a portable manifest, listing details, icon, installation guide and license. The ChatGPT upload uses the build without a recommendation.
