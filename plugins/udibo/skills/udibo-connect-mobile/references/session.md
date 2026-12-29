# One pending sign-in per app

Use this with [React Native](react-native.md) or [Expo](expo.md) and the
[server](server.md). This pattern requires an app backend. The public
native app and its own backend are parts of the same OAuth client.
The app keeps an independent one-use proof while the backend keeps
the PKCE verifier, nonce, expiry and expected state. Neither a link
nor a copied browser URL gives the holder an app session.

Expose a fixed HTTPS JSON POST transport to your own app server.
Reject redirects, non-200 status and non-JSON responses. Supply only
the HTTP status on the error's `status` property. Omit cookies.
Keep request and response bodies out of logs. The app session is
a bearer credential for this backend only. This example never persists
it. The server derives identity from the validated ID token.

```js title="src/mobile-session.js"
const callback = "com.example.reports://callback";
const authorize = "https://login.example/api/oauth2/authorize";
export function createMobileSession(open, post) {
  let pending, session;
  function cancel() {
    pending?.abort();
    pending = undefined;
  }
  async function login() {
    if (pending || session) throw new Error("Already active");
    const attempt = new AbortController();
    pending = attempt;
    const timer = setTimeout(() => attempt.abort(), 120000);
    function current() {
      if (pending !== attempt || attempt.signal.aborted) throw new Error("Expired");
    }
    try {
      const { url, proof } = await post("/start", {}, attempt.signal);
      current();
      if (typeof url !== "string" || !url.startsWith(authorize + "?") ||
          url.includes("#") || typeof proof !== "string" ||
          !/^[\w-]{43}$/.test(proof)) throw new Error("Start");
      const link = await open(url, callback, attempt.signal);
      current();
      if (!link.startsWith(callback + "?") || link.includes("#")) throw new Error("Callback");
      const reply = await post("/finish", { proof, link }, attempt.signal);
      current();
      if (typeof reply.session !== "string" || !/^[\w-]{43}$/.test(reply.session)) {
        throw new Error("Session");
      }
      session = reply.session;
    } catch {
      throw new Error("Sign-in incomplete");
    } finally {
      clearTimeout(timer);
      if (pending === attempt) pending = undefined;
    }
  }
  async function me() {
    const active = session;
    if (!active) throw new Error("Sign in first");
    try {
      const viewer = await post("/me", { session: active });
      if (session !== active) throw new Error("Session changed");
      return viewer;
    } catch (error) {
      if (session === active && error?.status === 401) session = undefined;
      throw error;
    }
  }
  async function logout() {
    cancel();
    const active = session;
    session = undefined;
    if (active) await post("/logout", { session: active });
  }
  return { login, cancel, me, logout };
}
```

Create one instance at the app's session boundary. Wire Sign in to
`login()`, then read `me()` to render the account. Bind a visible Cancel
button and teardown to `cancel()`. Clear private UI, local caches and
navigation history on logout or invalid session. Treat 403 as a denied
action and outages as unavailable. Do not restore earlier views on a
late response. If the logout POST fails, report that server revocation
is unconfirmed. Keep the app signed out. Local logout leaves the
system browser's provider session alone.

A process restart requires fresh login here. If persistence is required,
design a separate rotating, revocable server session with platform
Keychain or Keystore protection and device-local unlock. Keep credentials
out of AsyncStorage, route params, state persistence and cloud backups.
