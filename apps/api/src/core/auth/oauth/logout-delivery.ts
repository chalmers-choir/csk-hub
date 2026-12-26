import { and, eq, isNull, lte, lt, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import { oauthClient } from "@/core/db/schema/auth"
import { oauthClaimSnapshot, oauthLoginBinding, oauthLogoutDelivery } from "@/core/db/schema/oauth-logout"
import { logger } from "@/core/logging"
import { loginClaims } from "./login-claims"
import { isTrustedLogoutUri } from "./logout-config"

export const logoutEvent = "http://schemas.openid.net/event/backchannel-logout"
const day = 24 * 60 * 60 * 1000
const maxAge = 9 * 60 * 1000
const retryDelays = [5_000, 15_000, 30_000, 60_000, 120_000]

type Delivery = typeof oauthLogoutDelivery.$inferSelect
type Signer = (payload: ReturnType<typeof logoutClaims>) => Promise<string>

export function logoutClaims(
  row: Pick<Delivery, "id" | "clientId" | "userId" | "sessionId" | "eventAt">,
  issuer: string
) {
  const iat = Math.floor(row.eventAt.getTime() / 1000)
  return {
    iss: issuer,
    aud: row.clientId,
    sub: row.userId,
    ...(row.sessionId ? { sid: row.sessionId } : {}),
    iat,
    exp: iat + 600,
    jti: row.id,
    events: { [logoutEvent]: {} }
  }
}

export async function checkLogoutRegistrations(database: Database, origins: ReadonlySet<string>) {
  const clients = await database.select().from(oauthClient)
  for (const client of clients) {
    if (!client.backchannelLogoutUri) continue
    if (
      client.subjectType === "pairwise" ||
      !isTrustedLogoutUri(client.backchannelLogoutUri, client.redirectUris, origins)
    )
      throw new Error("An OIDC logout registration is outside the configured trusted origins")
  }
}

/** Compare the exact released claims, not a duplicate role calculation. This also catches
 * date-based membership changes without requiring a database write at midnight. */
export async function recordLoginClaims(
  database: Database,
  clientId: string,
  userId: string,
  claims: Record<string, string[]>
) {
  const registered = await database
    .select({ uri: oauthClient.backchannelLogoutUri })
    .from(oauthClient)
    .where(eq(oauthClient.clientId, clientId))
  if (!registered[0]?.uri) return
  const fingerprint = JSON.stringify(
    Object.keys(claims)
      .sort()
      .map((key) => [key, [...(claims[key] ?? [])].sort()])
  )
  await database.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(oauthClaimSnapshot)
      .values({ clientId, userId, fingerprint })
      .onConflictDoNothing()
      .returning({ clientId: oauthClaimSnapshot.clientId })
    if (inserted) return
    const changed = await tx
      .update(oauthClaimSnapshot)
      .set({ fingerprint })
      .where(
        and(
          eq(oauthClaimSnapshot.clientId, clientId),
          eq(oauthClaimSnapshot.userId, userId),
          sql`${oauthClaimSnapshot.fingerprint} <> ${fingerprint}`
        )
      )
      .returning({ fingerprint: oauthClaimSnapshot.fingerprint })
    if (changed.length) await tx.execute(sql`SELECT csk_queue_oauth_logout(${userId}, NULL, ${clientId})`)
  })
}

async function reconcileClaims(database: Database) {
  const snapshots = await database.select().from(oauthClaimSnapshot).where(sql`EXISTS (
    SELECT 1 FROM oauth_login_binding b WHERE b.client_id = ${oauthClaimSnapshot.clientId}
      AND b.user_id = ${oauthClaimSnapshot.userId})`)
  for (const { clientId, userId } of snapshots) {
    await recordLoginClaims(database, clientId, userId, await loginClaims(database, clientId, userId))
  }
}

async function claimDelivery(database: Database, now: Date) {
  return database.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(oauthLogoutDelivery)
      .where(and(isNull(oauthLogoutDelivery.failedAt), lte(oauthLogoutDelivery.nextAttemptAt, now)))
      .orderBy(oauthLogoutDelivery.nextAttemptAt)
      .limit(1)
      .for("update", { skipLocked: true })
    if (!row) return
    const [claimed] = await tx
      .update(oauthLogoutDelivery)
      .set({ attempts: row.attempts + 1, nextAttemptAt: new Date(now.getTime() + 30_000) })
      .where(eq(oauthLogoutDelivery.id, row.id))
      .returning()
    return claimed
  })
}

export async function deliverLogout(
  database: Database,
  options: { issuer: string; origins: ReadonlySet<string>; sign: Signer; fetcher?: typeof fetch; now?: () => Date }
): Promise<boolean> {
  const now = options.now ?? (() => new Date())
  const row = await claimDelivery(database, now())
  if (!row) return false
  const owned = and(eq(oauthLogoutDelivery.id, row.id), eq(oauthLogoutDelivery.attempts, row.attempts))
  if (now().getTime() - row.eventAt.getTime() >= maxAge) {
    await database.update(oauthLogoutDelivery).set({ failedAt: now() }).where(owned)
    logger.warn("oauth.logout.delivery-expired", { attempts: row.attempts })
    return true
  }
  const [client] = await database.select().from(oauthClient).where(eq(oauthClient.clientId, row.clientId))
  if (
    !client?.backchannelLogoutUri ||
    client.subjectType === "pairwise" ||
    !isTrustedLogoutUri(client.backchannelLogoutUri, client.redirectUris, options.origins) ||
    (client.backchannelLogoutSessionRequired && !row.sessionId)
  ) {
    await database.update(oauthLogoutDelivery).set({ failedAt: now() }).where(owned)
    logger.warn("oauth.logout.registration-unavailable")
    return true
  }
  try {
    const token = await options.sign(logoutClaims(row, options.issuer))
    const response = await (options.fetcher ?? fetch)(client.backchannelLogoutUri, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ logout_token: token }),
      redirect: "manual",
      signal: AbortSignal.timeout(5_000)
    })
    await response.body?.cancel()
    if (response.status !== 200 && response.status !== 204) throw new Error("receiver-failed")
    await database.delete(oauthLogoutDelivery).where(owned)
    logger.audit("oauth.logout.delivered", { attempts: row.attempts })
  } catch {
    // The receiver may have consumed the request even if reading the response failed. Retrying
    // the same jti and event time makes that ambiguous outcome safe; never extend the cutoff.
    const retryAt = new Date(
      now().getTime() + (retryDelays[Math.min(row.attempts - 1, retryDelays.length - 1)] ?? 120_000)
    )
    await database.update(oauthLogoutDelivery).set({ nextAttemptAt: retryAt }).where(owned)
    logger.warn("oauth.logout.delivery-failed", { attempts: row.attempts })
  }
  return true
}

async function prune(database: Database) {
  const cutoff = new Date(Date.now() - day)
  await database.delete(oauthLoginBinding).where(lt(oauthLoginBinding.seenAt, cutoff))
  await database.delete(oauthClaimSnapshot).where(sql`NOT EXISTS (
    SELECT 1 FROM oauth_login_binding b WHERE b.client_id = ${oauthClaimSnapshot.clientId}
      AND b.user_id = ${oauthClaimSnapshot.userId})`)
  await database.delete(oauthLogoutDelivery).where(lt(oauthLogoutDelivery.failedAt, cutoff))
}

export function startLogoutWorker(database: Database, options: Parameters<typeof deliverLogout>[1]) {
  let stopping = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let resume: (() => void) | undefined
  let nextReconcile = 0
  async function run() {
    while (!stopping) {
      try {
        if (Date.now() >= nextReconcile) {
          await prune(database)
          await reconcileClaims(database)
          nextReconcile = Date.now() + 60_000
        }
        // Give a large queue multiple bounded deliveries without sleeping between every row.
        for (let i = 0; !stopping && i < 20 && (await deliverLogout(database, options)); i++) {
          /* drain */
        }
      } catch {
        logger.warn("oauth.logout.worker-failed")
      }
      if (stopping) break
      await new Promise<void>((resolve) => {
        resume = resolve
        timer = setTimeout(resolve, 2_000)
      })
    }
  }
  const running = run()
  return {
    async stop() {
      stopping = true
      clearTimeout(timer)
      resume?.()
      await running
    }
  }
}
