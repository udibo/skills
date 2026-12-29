# Pilot single sign-on for one customer

Keep connection setup, domain verification, tests against the real
directory, approval and activation with the human administrators. No
agent manages SSO. Do not request setup links, secrets or assertions.
Udibo's organization connections currently accept **OIDC only**.
For a SAML-only customer, stop the native setup. Use the SAML checks
below for an existing service provider or a separately approved bridge.
Never enter SAML metadata as an OIDC issuer.

## Organization connection

Have the organization administrator verify the exact email domain through
the dashboard's DNS challenge. The tenant-wide generic OIDC provider
does not restrict access to a customer. In the selected organization, the
administrator prepares a draft with the upstream issuer, client ID,
credentials and minimum scopes. Register the displayed upstream callback
exactly at the IdP. Keep the downstream app callback registered separately
at Udibo. Only the administrator handles credentials and any setup link.

Have the administrator test this draft and check the expected issuer,
subject, verified email and verified domain before activating it. While
testing an edit, check that the current configuration still serves users.
If multiple connections are active, review which is the default for
domain routing. Leave automatic account creation off unless the
organization explicitly approved it. Validate Udibo's own access token
and membership in the app. An upstream token cannot authorize the app.

## Rollout checks

1. Record the organization, app, environment and existing account mapping.
   Route by explicit workspace or invitation, then check membership. Keep
   a tested administrator recovery route. A verified domain alone grants
   no access. Provisioning and deactivation require a separate lifecycle
   plan, even if a directory authenticates the user.
2. For OIDC, register the exact callback per application. Validate the
   configured issuer, audience, signature, expiry, nonce, state and PKCE.
   Map verified issuer and subject to the existing account. Pairwise
   subjects can differ across apps. Keep the app's client separate from
   any upstream directory registration.
3. For SAML, distinguish the SP entity ID (audience) from the ACS (recipient
   and destination). Exchange authenticated metadata with the IdP owner.
   Use a maintained SP library for request correlation, trusted signatures,
   issuer, audience, destination, time and replay checks. Use a stable
   agreed subject mapping. For rollover verify the new signing certificate
   independently and test the planned overlap before retiring the old one.
4. Keep the approved connection active while testing the exact draft.
   Changes invalidate that test. Use synthetic existing, new, dual-team and
   removed users locally. Test both a fresh login and a pre-existing session
   against the proposed policy. A directory-only team must refuse password
   access through either path. Other teams keep their policy.
5. Stop on an ambiguous mapping, a new duplicate account, lost administrator
   access or unexpected access. Have the owner restore the last approved
   configuration for this customer and verify it before expanding the pilot.
   Never join accounts by matching email alone.
