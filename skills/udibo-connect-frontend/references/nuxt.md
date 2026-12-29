# Nuxt

**Versions** · Nuxt 4.7.1, Vue 3.5.47 and `@udibo/oauth2` 0.137.1.
This adapts the Vue and BFF contracts in udibo/oauth2 tag 0.137.1 to a Nuxt
page. It needs no Nuxt auth module. Keep the existing Nitro deployment.

## Browser sign-in

Place the [browser module](../SKILL.md#browser-module) at the project root's
`src/account.ts`. Adjust the relative import for a custom source directory.
Serve the page through `<NuxtPage />`. Route `/auth/*` and `/api/report` to
the same-origin BFF ahead of Nitro page routing. Preserve the backend's
response status, Location and all Set-Cookie headers separately. Keep
`/account`, `/auth/login` and `/auth/callback` outside login-enforcing
route middleware. Match the callback to the public origin.

```vue title="app/pages/account.vue"
<script setup lang="ts">
import { onMounted, onUnmounted, shallowRef } from "vue";
import { connect, type View } from "../../src/account";

const account = shallowRef<View | null>(null);
let disconnect: (() => void) | undefined;
onMounted(() => { disconnect = connect(view => { account.value = view; }); });
onUnmounted(() => disconnect?.());
</script>

<template>
  <main>
    <h1>Account</h1>
    <p role="status">{{ account?.text ?? "Checking session…" }}</p>
    <button v-if="account" type="button" @click="account.run">{{ account.button }}</button>
  </main>
</template>
```

Keep credentials in private server configuration, outside
`runtimeConfig.public`. This page probes after hydration. If a personalized
server render is needed, read the session on the current Nitro event, or
forward only the session cookie and CSRF header to a fixed trusted BFF with
redirects disabled. Serialize only the display fields. Exclude personalized
routes and payloads from prerendering, shared caches and stale-while-revalidate.

## Protected API

Keep the report in component state. A Nuxt route middleware check cannot
authorize a Nitro handler. Require a valid access token, the report scope
and the user's access to that record at the API. Use `BffClient.fetch` in the
browser. Keep raw session and token data out of the Nuxt payload.

## Check locally

Open separate anonymous and signed-in contexts using invented data. Check
the initial HTML, Nuxt payload, hydrated page and a client-side navigation.
Only the signed-in view should show the report after hydration. Verify
401 offers Sign in and 403 displays Access denied. Choose Sign out, check
POST and CSRF, clear per-user data caches and verify a fresh request fails.
