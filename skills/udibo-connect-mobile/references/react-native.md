# React Native without Expo

For a React Native 0.88.2 app with React 19.3.0 and owned iOS and Android
projects, use the platform browser and Linking. Keep a working native
OIDC integration if present. This is the browser adapter for the
[session flow](session.md). It needs no Expo or webview dependency.

## Claim the callback

- Pick a reverse-domain scheme for this app **and environment**. In
  Xcode, Target → Info → URL Types, add the scheme
  `com.example.reports` to CFBundleURLSchemes. Forward URL events to
  RCTLinkingManager from `scene:openURLContexts:` for scene-based apps
  or `application:openURL:options:` on the app delegate otherwise. Preserve other
  handlers. Confirm the running scene actually receives a URL event.
- In AndroidManifest.xml add an intent filter to the existing exported
  MainActivity. Use action `android.intent.action.VIEW`, categories
  `android.intent.category.DEFAULT` and `android.intent.category.BROWSABLE`,
  with scheme `com.example.reports` and host `callback` on one data element.
  Use a singleTask activity or verify the existing activity forwards new
  intents to React Native. Check the merged manifest for overlaps.
- Rebuild both apps. Do not put the callback through a navigation route
  that logs or saves URLs. Reserve it before analytics and route
  persistence. Test on each OS with a deliberate wrong-host link.
  For verified HTTPS links configure platform associations and delegate
  the universal link to the same handler. Keep the login host separate.

## Open from a user action

This adapter requires the approved HTTPS authorization URL to open in an
external browser. Where OS link handling cannot ensure that, use the
application's trusted system browser adapter. Never embed the login page.
Subscribe before launch. Close the listener on cancellation or timeout.
A cold launch has no matching in-memory proof. Ignore the initial URL
and offer a fresh sign-in. A background event alone is not cancellation.

```js title="src/native-browser.js"
import { Linking } from "react-native";

export function openNative(url, callback, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error("Cancelled"));
    function stop() { finish(null); }
    function finish(value) {
      listener.remove();
      signal.removeEventListener("abort", stop);
      if (value === null) reject(new Error("Browser closed"));
      else resolve(value);
    }
    const listener = Linking.addEventListener("url", event => {
      if (event.url.startsWith(callback + "?")) finish(event.url);
    });
    signal.addEventListener("abort", stop, { once: true });
    Linking.openURL(url).catch(stop);
  });
}
```

Pass `openNative` to `createMobileSession`. Use the existing native HTTPS
transport with redirects disabled on both platforms. React Native's
default fetch may follow redirects even when the caller requests an
error. Check this with a 307 to a second synthetic origin before sending
anything sensitive. If transport or OS routing is uncertain, stop.
