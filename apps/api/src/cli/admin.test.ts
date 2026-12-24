import { afterAll, beforeEach, expect, test } from "bun:test"
import { eq } from "drizzle-orm"
import { createAuth } from "@/core/auth/create-auth"
import { account, user } from "@/core/db/schema/auth"
import { createTestDatabase, describeWithDatabase } from "../../test/database"
import { createTestMailer } from "../../test/mailer"
import { bootstrapAdmin, recoverAdmin } from "./admin"

const database = await createTestDatabase()
const origin = "http://localhost:3000"

describeWithDatabase("admin bootstrap and recovery", database, (t) => {
  afterAll(() => t.drop())

  const { mailer, sent } = createTestMailer()
  const auth = createAuth({
    database: t.db,
    baseURL: origin,
    production: true,
    secret: "admin-cli-disposable-test-secret",
    mailer
  })

  beforeEach(() => {
    sent.length = 0
  })

  function uniqueEmail() {
    return `${crypto.randomUUID()}@example.test`
  }

  test("creates the named Admin without a password and sends an activation invitation", async () => {
    const email = uniqueEmail()

    expect(await bootstrapAdmin({ auth, database: t.db, email, name: "First Admin" })).toEqual({
      kind: "invited"
    })

    const [created] = await t.db.select().from(user).where(eq(user.email, email))
    expect(created).toMatchObject({ name: "First Admin", role: "admin", emailVerified: false, banned: false })
    const credentials = await t.db
      .select({ password: account.password })
      .from(account)
      .where(eq(account.userId, created?.id as string))
    expect(credentials.every(({ password }) => !password)).toBe(true)

    const [invitation] = sent
    expect(invitation?.to).toBe(email)
    expect(invitation?.url).toContain(`${origin}/api/auth/magic-link/verify?token=`)
    expect(invitation?.url).toContain("callbackURL=%2Factivate")
  })

  test("does not refuse just because another Admin exists", async () => {
    await bootstrapAdmin({ auth, database: t.db, email: uniqueEmail(), name: "One" })
    const second = uniqueEmail()

    expect(await bootstrapAdmin({ auth, database: t.db, email: second, name: "Two" })).toEqual({
      kind: "invited"
    })
  })

  test("resends the activation to an Admin who has not activated yet", async () => {
    const email = uniqueEmail()
    await bootstrapAdmin({ auth, database: t.db, email, name: "Pending" })
    sent.length = 0

    expect(await bootstrapAdmin({ auth, database: t.db, email, name: "Pending" })).toEqual({
      kind: "activation-resent"
    })
    expect(sent.map(({ to }) => to)).toEqual([email])
    expect(await t.db.select().from(user).where(eq(user.email, email))).toHaveLength(1)
  })

  test("sends a recovery email to an activated Admin", async () => {
    const email = uniqueEmail()
    await auth.api.createUser({ body: { email, name: "Active", password: "an-admin-password", role: "admin" } })
    await t.db.update(user).set({ emailVerified: true }).where(eq(user.email, email))

    expect(await bootstrapAdmin({ auth, database: t.db, email, name: "Active" })).toEqual({
      kind: "recovery-sent"
    })
    const [recovery] = sent
    expect(recovery?.to).toBe(email)
    expect(recovery?.url).toContain(`${origin}/api/auth/reset-password/`)
  })

  test("refuses to promote an existing non-admin; that stays a separate operation", async () => {
    const email = uniqueEmail()
    await auth.api.createUser({ body: { email, name: "Member", role: "user" } })

    expect(await bootstrapAdmin({ auth, database: t.db, email, name: "Member" })).toEqual({
      kind: "refused",
      reason: "not-admin"
    })
    const [unchanged] = await t.db.select().from(user).where(eq(user.email, email))
    expect(unchanged?.role).toBe("user")
    expect(sent).toEqual([])
  })

  test("recover sends a password-reset email to an existing Admin", async () => {
    const email = uniqueEmail()
    await auth.api.createUser({ body: { email, name: "Locked out", password: "an-admin-password", role: "admin" } })

    expect(await recoverAdmin({ auth, database: t.db, email: email.toUpperCase() })).toEqual({ kind: "recovery-sent" })

    const [recovery] = sent
    expect(recovery?.to).toBe(email)
    expect(recovery?.url).toContain(`${origin}/api/auth/reset-password/`)
  })

  test("recover refuses anyone who is not an Admin, and a deactivated Admin", async () => {
    const member = uniqueEmail()
    await auth.api.createUser({ body: { email: member, name: "Member", role: "user" } })
    const deactivated = uniqueEmail()
    await auth.api.createUser({ body: { email: deactivated, name: "Gone", role: "admin" } })
    await t.db.update(user).set({ banned: true }).where(eq(user.email, deactivated))

    expect(await recoverAdmin({ auth, database: t.db, email: member })).toEqual({
      kind: "refused",
      reason: "not-admin"
    })
    expect(await recoverAdmin({ auth, database: t.db, email: uniqueEmail() })).toEqual({
      kind: "refused",
      reason: "not-found"
    })
    expect(await recoverAdmin({ auth, database: t.db, email: deactivated })).toEqual({
      kind: "refused",
      reason: "deactivated"
    })
    expect(sent).toEqual([])
  })
})
