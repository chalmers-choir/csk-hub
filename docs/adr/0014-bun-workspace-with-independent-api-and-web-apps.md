---
status: accepted
---

# A Bun workspace with independently built API and web applications

We use a Bun workspace with independently built and deployed API and web applications. This
replaces Next.js with a standalone HTTP API and a browser SPA. The web app uses the published
HTTP contract and never imports API modules. The API owns feature rules and authorization so
every client goes through the same implementation.

See the [workspace guide](../architecture/README.md#workspace-packages) for package responsibilities.
