# Embed an invitation review panel

Use this browser module in the authenticated app with the
[server route](admin-portal.md). Mount into an empty element inside the
current workspace. Do not place account data in an iframe, third-party
script, page cache or public HTML. This panel lets a customer admin
refresh the status without reloading the app. UI visibility never
authorizes a request.

```js title="ui/invitations.mjs"
export function showInvitations(root, org, reviewPageEnabled = false) {
  const label = document.createElement("p");
  label.setAttribute("role", "status");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Check invitations";
  const review = document.createElement("a");
  review.textContent = "Review invitations";
  review.hidden = true;
  root.replaceChildren(label, button, review);
  let active;
  const clear = () => {
    active?.abort();
    active = undefined;
    label.textContent = "";
    review.hidden = true;
    review.removeAttribute("href");
    button.disabled = false;
  };
  const check = async () => {
    clear();
    const attempt = new AbortController();
    active = attempt;
    button.disabled = true;
    label.textContent = "Checking invitations…";
    try {
      if (typeof org !== "string" || !/^[0-9a-f-]{36}$/.test(org)) throw new Error();
      const res = await fetch("/account/review/" + org, {
        headers: { "X-CSRF": "1" }, signal: attempt.signal, mode: "same-origin",
        redirect: "error", cache: "no-store",
      });
      if (attempt !== active) return;
      if (res.status === 401) label.textContent = "Sign in to review invitations.";
      else if (res.status === 403) label.textContent = "Review access denied.";
      else {
        if (res.status !== 200) throw new Error();
        const data = await res.json();
        if (attempt !== active) return;
        if (typeof data?.outstanding !== "boolean") throw new Error();
        label.textContent = data.outstanding
          ? "Outstanding email invitations."
          : "No outstanding email invitations.";
        if (data.outstanding && reviewPageEnabled === true) {
          review.href = "/account/review/" + org + "/invitations";
          review.hidden = false;
        }
      }
    } catch {
      if (attempt === active) label.textContent = "Invitation status unavailable.";
    } finally {
      if (attempt === active) button.disabled = false;
    }
  };
  button.addEventListener("click", check);
  window.addEventListener("pagehide", clear);
  return () => {
    clear();
    button.removeEventListener("click", check);
    window.removeEventListener("pagehide", clear);
    root.replaceChildren();
  };
}
```

Pass the root DOM node and the selected organization UUID to
`showInvitations`. Set the third parameter to true only if you have
implemented the protected review page in the portal guide. Its link
opens a GET for review and cannot withdraw an invitation. Run the
returned cleanup before switching workspaces,
signing out or removing the view. Also clear the panel on expiry, lost
permission or an invalidation signal. Do not reuse old data on failure.
Recheck on every deliberate refresh.

Test keyboard activation, the accessible status message, switching while
a read is pending, logout, a failed server read and a direct request as a
non-manager. A 403 or outage must never appear as zero invitations.
Verify the browser receives no organization list, credential, setup
link or invitee data.
