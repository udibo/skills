# Expo development build

For Expo 58.1.5, React Native 0.88.2, React 19.3.0 and
`expo-web-browser` 58.1.0 use the system authentication session. Check
the installed versions and lockfile first. Obtain approval for any
dependency or native build change. Use a development build for your
own app identifier. Expo Go cannot supply that registration.

1. In app configuration keep the existing iOS bundle identifier and
   Android package. Add `com.example.reports` to the app's schemes,
   retaining the existing entries. Check the effective configuration
   for each build profile and update channel. Do not regenerate an
   owned native project without first reviewing the diff.
2. Rebuild and install a development client for each platform after
   changing the scheme. A JS update alone cannot register it. Reserve
   `com.example.reports://callback` in the router without storing the
   query in navigation state, analytics, URL logs or an error report.
   Use distinct schemes and client registrations across environments.
3. Use the [session flow](session.md) from a button on a stable screen.
   A single session owns the return. Do not redeem from a second
   Linking listener or an Expo Router mount. Drop cold-start callbacks
   without the original attempt. Keep the host-bearing redirect literal.
   A generated development URL can change across builds.

```js title="src/expo-browser.js"
import * as WebBrowser from "expo-web-browser";
import { fetch as expoFetch } from "expo/fetch";

export async function openExpo(url, callback, signal) {
  if (signal.aborted) throw new Error("Cancelled");
  const result = await WebBrowser.openAuthSessionAsync(url, callback);
  if (signal.aborted || result.type !== "success") throw new Error("Browser closed");
  return result.url;
}

export async function postMobile(path, body, signal) {
  if (!["/start", "/finish", "/me", "/logout"].includes(path)) throw new Error("Route");
  const cookiePolicy = "omit";
  const response = await expoFetch("https://reports.example/mobile" + path, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), signal, redirect: "error", credentials: cookiePolicy,
  });
  if (response.status !== 200 || !/^application\/json(?:;|$)/i.test(response.headers.get("content-type") ?? "")) {
    throw Object.assign(new Error("Request refused"), { status: response.status });
  }
  return response.json();
}
```

Pass `openExpo` and `postMobile` to `createMobileSession`. Use only your
own fixed HTTPS app endpoint. Cancel clears the local attempt even if
the browser stays open. Let the browser close before starting again.
The browser may report success for a prefix match. The client and
server must both verify the full callback. Test iOS cancel, Android Back,
re-entry, a wrong host, and a stale response after an app update.
