# TanStack Start for React

**Versions** · `@tanstack/react-start` 1.170.3, `@tanstack/react-router`
1.172.1, React and React DOM 19.3.1 and `@udibo/oauth2` 0.137.1.
This adapts the generic client from udibo/oauth2 tag 0.137.1 to a file route.
Keep the current route generator and the project's server entry point.

## Browser sign-in

In the existing file-based router, expose a public `/account` route. In
`src/routes/account.tsx`, import `createFileRoute` from
`@tanstack/react-router` and `AccountPanel` from `../components/AccountPanel`.
Export `const Route = createFileRoute("/account")({ component: AccountPanel })`.
Keep the route outside protected layout redirects. Use this component with
the [browser module](../SKILL.md#browser-module).

```tsx title="src/components/AccountPanel.tsx"
import { useEffect, useState } from "react";
import { connect, type View } from "../account";

export function AccountPanel() {
  const [account, update] = useState<View | null>(null);
  useEffect(() => connect(update), []);
  return (
    <main>
      <h1>Account</h1>
      <p role="status">{account?.text ?? "Checking session…"}</p>
      {account && <button type="button" onClick={account.run}>{account.button}</button>}
    </main>
  );
}
```

Reserve `/auth/*` and `/api/report` for the same-origin backend before
Start's document handler. The login goes through a full browser navigation.
Keep the server callback out of route preloading and `beforeLoad`. Render
the neutral placeholder during SSR. Create router and query state per
request. Keep credentials in server-only modules, outside loader results,
dehydrated queries and serialized router context. Send personalized data
with private, no-store caching.

## Protected API

`beforeLoad` can decide what to render. Each server function and API still
needs its own authentication, scope and record checks. Let the account
view call the BFF with `BffClient.fetch`. A server function that needs a
session must read the current request locally or forward only its session
cookie and CSRF header to the fixed backend without following redirects.

## Check locally

Test SSR, hydration and client navigation with two independent browser
contexts. Sign in as an invented user, verify reload and request the report.
Check 401 offers Sign in and 403 hides the report while keeping Sign out.
After POST logout, remove user-specific queries, invalidate protected loader
data and verify browser Back and a fresh request reveal no private content.
