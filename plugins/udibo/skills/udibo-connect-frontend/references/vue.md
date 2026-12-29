# Vue

**Versions** · Vue 3.5.47 and `@udibo/oauth2` 0.137.1.
Based on udibo/oauth2 tag 0.137.1, TypeScript Vue guide and client source.
Preserve the installed Vue Router and build setup.

## Browser sign-in

Register this component at the public `/account` route. Use the
[browser module](../SKILL.md#browser-module) with the application's
same-origin BFF. Reserve `/auth/*` and `/api/report` ahead of the history
fallback. For a local SPA, proxy those paths from the dev origin. Match the
registered `/auth/callback` to that origin. Let the Sign in button leave
the router for a full document navigation.

```vue title="src/AccountView.vue"
<script setup lang="ts">
import { onMounted, onUnmounted, shallowRef } from "vue";
import { connect, type View } from "./account";

const view = shallowRef<View | null>(null);
let stop: (() => void) | undefined;
onMounted(() => { stop = connect(next => { view.value = next; }); });
onUnmounted(() => stop?.());
</script>

<template>
  <section aria-label="Account">
    <p role="status">{{ view?.text ?? "Checking session…" }}</p>
    <button v-if="view" type="button" @click="view.run">{{ view.button }}</button>
  </section>
</template>
```

For SSR, create a fresh Vue app and state per request. The example renders
the same loading message on the server and during hydration. To show an
initial name, read the current request's session server-side, provide the
display field on that app only, and use the framework's safe serializer.
Send private, no-store HTML. Avoid a module-level reactive session or
caching this page in KeepAlive across accounts.

## Protected API

The mounted view reads the session and only then calls the same-origin
report endpoint with `BffClient.fetch`. Enforce authentication, scope and
ownership on that endpoint independently of a navigation guard. Keep tokens
out of Vue state, rendered markup and browser storage.

## Check locally

Render two requests concurrently with separate cookie jars. Sign in as an
invented user in one. Verify the other still offers Sign in. Reload the first
page, then check report 401, report 403 and session failure produce distinct
states. Verify a POST logout without the CSRF header fails for a signed-in
browser. Choose Sign out, reload and check the report is inaccessible.
