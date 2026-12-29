# SvelteKit

**Versions** · `@sveltejs/kit` 3.7.0, Svelte 5.63.0 and `@udibo/oauth2` 0.137.1.
This uses the generic browser client in udibo/oauth2 tag 0.137.1. Retain
the app's adapter and server hooks. Confirm the route layout in the project.

## Browser sign-in

Mount this public `/account` page with the
[browser module](../SKILL.md#browser-module). Route `/auth/*` and
`/api/report` through a same-origin backend before the SvelteKit page
handler. Keep the exact `/auth/callback` on the server and exempt it from
sign-in guards. The button navigates to the BFF and a fresh page load
probes the resulting session.

```svelte title="src/routes/account/+page.svelte"
<script lang="ts">
  import { onMount } from "svelte";
  import { connect, type View } from "../../account";

  let view = $state<View | null>(null);
  onMount(() => connect(next => { view = next; }));
</script>

<h1>Account</h1>
<p role="status">{view?.text ?? "Checking session…"}</p>
{#if view}
  <button type="button" onclick={view.run}>{view.button}</button>
{/if}
```

Keep the mount function synchronous so Svelte runs its cleanup. For private
SSR route data, validate the current request's session in server code and
store only its request-scoped identity in `event.locals`. Check permissions
in each server load, action and endpoint that discloses data. Keep secrets
in server-only modules. Anything returned from a page load can reach the
browser. Never serialize tokens or put session state in a process-wide store.
Use private, no-store responses and exclude private data from prerendering.

## Protected API

The account view uses `BffClient.fetch` for a cookie and CSRF protected
report read and POST logout. If the report lives behind a SvelteKit server
endpoint, send only the required session cookie and header to a fixed BFF
without following redirects. Enforce scope and ownership at the report
service. If other routes cache account data, invalidate it on logout.

## Check locally

Use two local browser contexts with invented identities. Check the initial
SSR placeholder, sign in in one, reload and navigate away and back. Ensure
the second context never sees that report. Simulate 401 and 403 separately,
then sign out and verify a fresh report request returns 401. Check the HTML
and page data for token leaks and the absence of shared account data.
