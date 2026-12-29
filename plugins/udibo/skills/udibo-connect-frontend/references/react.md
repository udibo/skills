# React SPA

**Versions** · React and React DOM 19.3.1, `@udibo/oauth2` 0.137.1.
Based on udibo/oauth2 tag 0.137.1, TypeScript React and BFF guides. Check
the installed versions first. Keep the existing lockfile and router.

## Browser sign-in

Use the [browser module](../SKILL.md#browser-module) in a public `/account`
route below the existing React root. In development, send `/auth/*` and
`/api/report` through the dev server's same-origin proxy to the agreed
backend. Preserve redirects and each Set-Cookie header. The callback uses
the browser's origin and port. In production the server must handle
`/auth/callback` before the SPA rewrite to the index page.

```tsx title="src/AccountPage.tsx"
import { useEffect, useState } from "react";
import { connect, type View } from "./account";

export function AccountPage() {
  const [view, setView] = useState<View | null>(null);
  useEffect(() => connect(setView), []);
  return (
    <section aria-label="Account">
      <p role="status">{view?.text ?? "Checking session…"}</p>
      {view && <button type="button" onClick={view.run}>{view.button}</button>}
    </section>
  );
}
```

The effect returns the unsubscribe function, including on the extra mount in
development Strict Mode. Use one account view. If the app already uses
`OAuth2Provider` from `@udibo/oauth2/react`, reuse its `BffClient` and
`useOAuth2()` session state in place of a second probe. Keep this page
public so logout can finish without automatic sign-in. The BFF handles
the code exchange. Keep `OAuth2Callback` off this route.

## Protected API

After a signed-in probe, `client.fetch("/api/report")` sends the session
cookie and CSRF header. On the server, for example, give `HonoBff` a
configured `resourceServer`, mount `bff.protect("reports:read")` on the GET
route, and verify access to the specific report before reading its title.
Use the application's actual scope. A React route guard only affects display.

## Check locally

With an invented account, open the page signed out, choose Sign in, verify
the return path and reload. Expect one current name and report. Simulate
a session outage and expect Retry. A 401 from the report offers Sign in,
a 403 keeps Sign out and hides the title. Sign out by POST, clear any
user-specific query cache, reload and verify the report now returns 401.
Verify the browser receives no tokens in JSON, HTML or storage.
