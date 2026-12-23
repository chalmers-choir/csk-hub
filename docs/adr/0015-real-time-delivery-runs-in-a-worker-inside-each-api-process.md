---
status: proposed
---

# Real-time delivery runs in a worker inside each API process

In a long-running deployment, each API process runs a supervised worker that drains the
Postgres delivery outbox, including while the app is idle. The previous request-triggered
callbacks delayed pending work and retries until another activity request arrived. Running
delivery inside the API avoids deploying a separate service and couples delivery capacity to
API scaling. Workers share the outbox through database leases, and Redis streams carry outbox IDs.

See the [real-time delivery guide](../../apps/api/src/core/realtime/README.md#the-delivery-worker).
