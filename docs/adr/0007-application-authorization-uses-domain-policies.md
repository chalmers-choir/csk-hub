---
status: proposed
---

# Application authorization uses domain policies

Hub operations use server-side policies defined for specific actions and resources.
Better Auth owns authentication, sessions, and its native account permissions. Its
global roles cannot express scoped Position holdings, private Drafts, or retained
Conversation history. The Hub's domain model owns Groups and the relationships used
in those decisions.

The policy module resolves fresh identity and evaluates facts supplied by features.
Features own resource loading and coordinate writes with changes to those facts.
This keeps one policy per action while allowing features to enforce their own
transaction and lifecycle rules. See [application authorization](../architecture/authorization.md)
for current grants and transaction boundaries.
