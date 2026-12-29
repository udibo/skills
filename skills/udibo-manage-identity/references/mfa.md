# Require fresh proof for a sensitive operation

Make the decision on the server. Check permission, organization and resource
first. For a five-minute policy request `acr_values=urn:udibo:acr:mfa` and
`max_age=300` at authorization. For phishing-resistant proof, request
`acr_values=urn:udibo:acr:phr` with the same freshness limit and call
`recentProof(evidence, now, true)`. Require the exact `urn:udibo:acr:phr`
result even if a newly added passkey only achieves MFA during its first
72 hours. Bind the attempt to the intended operation,
subject and organization with single-use server state. Keep PKCE, nonce,
CSRF and exact redirect checks. A request or successful redirect alone
does not prove the factor was completed.

At an API use the verified access token or an authorized, active
introspection response. Ignore claims supplied by the browser. After
validating the issuer's response, bind the achieved evidence to the
same session and user. Use server time in Unix seconds. Check again just
before performing the approved operation.

```js
function recentProof({acr, auth_time}, now, phishingResistant = false) {
  const strong = acr === "urn:udibo:acr:phr";
  if (!strong && (phishingResistant || acr !== "urn:udibo:acr:mfa")) return false;
  return Number.isSafeInteger(now) && Number.isSafeInteger(auth_time) &&
    auth_time > 0 && now >= auth_time && now - auth_time <= 300;
}
```

Block a declined enrollment, a weaker result, a missing time, a future
timestamp or proof aged 301 seconds. Expiry or token refresh does not set
a new proof time. If stronger evidence is unavailable, keep the action
blocked. Allow a deliberate new attempt without redirect loops. Leave
policy, recovery, enrollment and factor reset to the authorized person.
Never ask for an authenticator seed, one-time code or recovery code.
