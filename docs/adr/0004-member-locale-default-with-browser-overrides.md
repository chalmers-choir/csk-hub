---
status: accepted
---

# A Member locale is a default with per-browser overrides

A Member's saved locale gives new browsers a default. A browser can then use a
different language through its `LOCALE` cookie without changing the Member's
preference for other browsers. Public URLs stay locale-neutral so shared links work
with each reader's language.

At startup, the web app uses the browser cookie if present. Otherwise it resolves the
session and loads the signed-in Member's saved locale before the first render, then
records that locale in the cookie. Swedish is the fallback when there is no saved
locale or the lookup fails. Changing the language in Account Settings updates the
saved preference and the current browser. See the
[web i18n guide](../development/internationalization.md#choosing-the-locale).
