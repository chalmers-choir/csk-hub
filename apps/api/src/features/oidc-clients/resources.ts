import { eq, sql } from "drizzle-orm"
import { type ChangeAuthor, logAccessChange, type RecordState } from "@/core/change-log"
import type { Database, Transaction } from "@/core/db"
import { oauthClient, oauthClientResource, oauthResource } from "@/core/db/schema/auth"
import type { ResourceCommand } from "./resource-command"

type Command<Action extends ResourceCommand["action"]> = Extract<ResourceCommand, { action: Action }>
type SaveCommand = Command<"registerResource"> | Command<"editResource">
type Resource = { identifier: string; scopes: string[] | null }

/** Why a command was refused, as the form shows it beside the field. */
type Issue = { path: (string | number)[]; code: string }

const resourceFields = {
  id: oauthResource.id,
  identifier: oauthResource.identifier,
  name: oauthResource.name,
  scopes: oauthResource.allowedScopes,
  disabled: oauthResource.disabled
}

export async function listResources(database: Database) {
  const rows = await database.select(resourceFields).from(oauthResource).orderBy(oauthResource.name)
  return rows.map((row) => ({ ...row, scopes: row.scopes ?? [], disabled: row.disabled ?? false }))
}

/** The scopes a client may be given: those of every enabled resource. */
export async function listOfferedScopes(database: Database) {
  const resources = await listResources(database)
  return new Set(resources.filter((resource) => !resource.disabled).flatMap((resource) => resource.scopes))
}

export function saveResource(
  database: Database,
  command: SaveCommand,
  author: ChangeAuthor
): Promise<Issue | undefined> {
  return database.transaction(async (tx) => {
    // Scope ownership is global, including disabled APIs and legacy grants.
    await tx.execute(sql`lock table oauth_resource in share row exclusive mode`)
    const resources = await tx.select(resourceFields).from(oauthResource)
    const clients = await tx.select({ scopes: oauthClient.clientCredentialsScopes }).from(oauthClient)
    const current = resources.find((row) => row.identifier === command.identifier)
    const usedScopes = new Set([...resources, ...clients].flatMap((row) => row.scopes ?? []))

    const issue = refusedResource(command, current) ?? refusedScopes(command.scopes, current?.scopes ?? [], usedScopes)
    if (issue) return issue

    if (current) {
      await tx
        .update(oauthResource)
        .set({ name: command.name, allowedScopes: command.scopes, updatedAt: new Date() })
        .where(eq(oauthResource.identifier, command.identifier))
      await logResource(tx, author, command.action, current, { ...current, name: command.name, scopes: command.scopes })
      return
    }
    const [created] = await tx
      .insert(oauthResource)
      .values({
        id: crypto.randomUUID(),
        identifier: command.identifier,
        name: command.name,
        allowedScopes: command.scopes,
        createdAt: new Date(),
        updatedAt: new Date()
      })
      .returning(resourceFields)
    if (!created) throw Error("The registered resource is missing")
    await logResource(tx, author, command.action, null, created)
  })
}

function refusedResource(command: SaveCommand, current: Resource | undefined): Issue | undefined {
  if (current && command.action === "registerResource")
    return { path: ["identifier"], code: "resource-already-registered" }
  if (!current && command.action === "editResource") return { path: ["identifier"], code: "resource-missing" }
}

function refusedScopes(scopes: string[], existing: string[], used: Set<string>): Issue | undefined {
  // Never release a scope for reassignment to another audience.
  if (existing.some((scope) => !scopes.includes(scope))) return { path: ["scopes"], code: "existing-scope-required" }

  const duplicate = scopes.findIndex((scope, index) => scopes.indexOf(scope) !== index)
  if (duplicate !== -1) return { path: ["scopes", duplicate], code: "duplicate-scope" }

  const taken = scopes.findIndex((scope) => !existing.includes(scope) && used.has(scope))
  if (taken !== -1) return { path: ["scopes", taken], code: "scope-already-registered" }
}

export function changeResourceOrigin(
  database: Database,
  { resourceId, identifier, newIdentifier }: Command<"changeResourceOrigin">,
  author: ChangeAuthor
): Promise<Issue | undefined> {
  return database.transaction(async (tx) => {
    // Keep the link set stable, including links removed by a concurrent client deletion.
    // These short table locks exclude writes, not token issuance reads.
    await tx.execute(sql`lock table oauth_resource, oauth_client, oauth_client_resource in share row exclusive mode`)
    const resources = await tx.select(resourceFields).from(oauthResource)
    const current = resources.find((row) => row.id === resourceId && row.identifier === identifier)
    if (!current) return { path: ["identifier"], code: "resource-missing" }
    if (newIdentifier === current.identifier) return
    if (resources.some((row) => row.identifier === newIdentifier))
      return { path: ["newIdentifier"], code: "resource-origin-in-use" }

    // Better Auth's links reference the audience, not the resource's stable row ID.
    const links = await tx
      .delete(oauthClientResource)
      .where(eq(oauthClientResource.resourceId, current.identifier))
      .returning()
    await tx
      .update(oauthResource)
      .set({ identifier: newIdentifier, updatedAt: new Date() })
      .where(eq(oauthResource.id, current.id))
    if (links.length)
      await tx.insert(oauthClientResource).values(links.map((link) => ({ ...link, resourceId: newIdentifier })))
    await logResource(tx, author, "changeResourceOrigin", current, { ...current, identifier: newIdentifier })
  })
}

/** Whether there was such a resource to turn on or off. */
export async function toggleResource(
  database: Database,
  { identifier, disabled }: Command<"toggleResource">,
  author: ChangeAuthor
) {
  return database.transaction(async (tx) => {
    const [current] = await tx
      .select(resourceFields)
      .from(oauthResource)
      .where(eq(oauthResource.identifier, identifier))
      .for("update")
    if (!current) return false
    if ((current.disabled ?? false) === disabled) return true
    await tx.update(oauthResource).set({ disabled, updatedAt: new Date() }).where(eq(oauthResource.id, current.id))
    await logResource(tx, author, disabled ? "disableResource" : "enableResource", current, { ...current, disabled })
    return true
  })
}

type ResourceSnapshot = {
  id: string
  identifier: string
  name: string | null
  scopes: string[] | null
  disabled: boolean | null
}

async function logResource(
  tx: Transaction,
  author: ChangeAuthor,
  command: string,
  before: ResourceSnapshot | null,
  after: ResourceSnapshot
) {
  const state = (row: ResourceSnapshot): RecordState => ({
    name: row.name ?? row.identifier,
    identifier: row.identifier,
    disabled: row.disabled ?? false,
    scopes: [...(row.scopes ?? [])].sort()
  })
  await logAccessChange(
    tx,
    { ...author, command },
    {
      kind: "api-resource",
      recordId: after.id,
      subjectUserId: null,
      before: before && state(before),
      after: state(after)
    }
  )
}
