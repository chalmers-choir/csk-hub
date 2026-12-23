# Organisation model cutover

You are probably here because `migrate` stopped with "Organisation redesign requires an empty Group
table". The migration `20261116194645_redesign-organisation-appointments` replaced how Groups,
Memberships and Positions are stored, and refuses to run on a database that still has Groups from
before it. Nothing was changed. New databases never see this. (An applied migration's message names this
file, so it stays here.)

## If the data is disposable

This erases the whole local database:

```bash
bun run ops reset --yes
bun run ops seed-demo --yes
```

## If the data must be kept

The migration drops the old Memberships, Positions and holdings without converting them. Plan and
review the cutover before you apply it:

1. Stop application writes, take a backup and verify that it restores. Rehearse on a local copy.
2. List the Groups, Sections and participation, and everything that refers to them, such as Event
   organisers and Targets. Decide what is discarded and what must be mapped to the new Groups.
3. Empty the Group table according to that plan. Users, Posts and read markers can stay. Don't use a
   blanket `CASCADE`, and don't edit the migration ledger to get past the check.
4. Redeploy the stack, so that its `migrate` job applies the migration. Then run
   `bun cli.ts org bootstrap --yes` in the `api` container's console. Restore the planned
   participation and references, and check rosters and affected Events before resuming writes.

If Group identities must survive in place, write and test a separate migration instead.

A database that applied an unmerged, earlier version of this migration does not rerun it. Reset it, or
plan its upgrade separately.

For everyday commands, see [database operations](../../../../docs/operations/database.md).
