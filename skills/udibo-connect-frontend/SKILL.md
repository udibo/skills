---
name: udibo-connect-frontend
description: Connect an existing React SPA, Vue, Nuxt, SvelteKit or TanStack Start UI to a same-origin OAuth backend for sign-in, session display, protected API requests and logout. Keep the existing issuer and server session.
license: MIT
metadata:
  version: "0.1.0"
  targets: "@udibo/oauth2@0.137.1, react@19.3.1, react-dom@19.3.1, vue@3.5.47, nuxt@4.7.1, @sveltejs/kit@3.7.0, svelte@5.63.0, @tanstack/react-start@1.170.3, @tanstack/react-router@1.172.1"
---

# Connect a frontend to its backend

Inspect the lockfile, router, rendering mode, public origin and auth routes.
Preserve the issuer, sessions and package manager. Plan the edits, tests and
rollback. Get approval before editing or installing. Honor prior approval.
Use only bundled instructions. Keep private settings out of chat.

| Frontend | Where the account view belongs |
| --- | --- |
| [React SPA](references/react.md) | Client route below the existing React root |
| [Vue](references/vue.md) | Vue Router page or an SSR app created per request |
| [Nuxt](references/nuxt.md) | App page served alongside Nitro |
| [SvelteKit](references/sveltekit.md) | File-based page with a browser mount |
| [TanStack Start](references/tanstack-start.md) | React file route in a server-rendered app |

## Confirm the server contract first

A same-origin backend for frontend (BFF) is required. If missing, agree on
one and use `udibo-add-to-project`. Reserve `/auth/*` and `/api/report`
before page routing. Pin the issuer and exact HTTPS `/auth/callback` URL.
The server owns state, S256 PKCE, code
exchange, refresh, secrets and tokens. Preserve existing nonce checks.
`DirectClient` 0.137.1 neither sends nor verifies a nonce. Keep a nonce-aware
handler where required. Use shared server storage and a Secure, HttpOnly,
SameSite=Lax session cookie. Keep session, report and personalized HTML
responses private and no-store. Never put tokens in browser storage or HTML.

Require `X-CSRF: 1` on cookie-authenticated session, API and POST logout
requests. Keep cross-origin credentialed access closed. On the server validate
the access token's issuer, audience, signature and lifetime or introspect it.
Enforce scope, membership and ownership before returning `{ title: string }`.

## Browser module

Map the fixed paths together. `login()` builds a URL for full navigation to
`/auth/login`. `getSession()` reads `/auth/session` and can return signed out
on service failure. Listen for errors first. `logout()` on the client only
builds a URL and emits an event. POST for local logout, suppress the 303
redirect and recheck. Provider sign-out is separate.

```ts title="src/account.ts"
import { BffClient } from "@udibo/oauth2/client";
export type View = { text: string; button: string; run: () => Promise<void> };

export function connect(render: (view: View | null) => void) {
  const client = new BffClient();
  let active = true, failed = false;
  const stop = client.subscribe(event => { if (event.type === "error") failed = true; });
  function show(text: string, button: string, run: View["run"]) {
    if (active) render({ text, button, run });
  }
  async function login() {
    const { url } = await client.login({ returnTo: "/account" });
    if (active) window.location.assign(url);
  }
  async function check() {
    render(null);
    failed = false;
    const session = await client.getSession();
    if (!active) return;
    if (failed) return show("Session unavailable", "Retry", check);
    if (!session.isAuthenticated) return show("Signed out", "Sign in", login);
    const name = session.user?.name ?? session.user?.sub;
    let report = "Report unavailable";
    try {
      const r = await client.fetch("/api/report", { redirect: "error" });
      if (r.status === 401) return show("Session expired", "Sign in", login);
      if (r.status === 403) report = "Access denied";
      if (r.ok) {
        const body = await r.json();
        if (typeof body?.title === "string") report = body.title;
      }
    } catch { /* Keep sign-out available when the API is offline. */ }
    show(`${typeof name === "string" ? name : "Account"} — ${report}`, "Sign out", logout);
  }
  async function logout() {
    render(null);
    try {
      const r = await client.fetch("/auth/logout", { method: "POST", redirect: "manual" });
      if (r.type !== "opaqueredirect" && !r.ok) throw new Error();
      if (active) await check();
    } catch { show("Could not confirm sign-out", "Retry", check); }
  }
  void check();
  return () => { active = false; stop(); };
}
```

Verify locally with invented users. Report results, remaining checks and rollback.
