import { afterAll, describe, expect, test } from "bun:test"
import {
  changeUserRoles,
  deactivateUser,
  eraseUser,
  findExistingUserEmails,
  getCurrentCapabilities,
  getMemberHistory,
  importUsers,
  inviteUser,
  listUsers,
  reactivateUser,
  resendInvitation,
  resetTwoFactor,
  updateUserDetails
} from "@csk-hub/api-client"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { createApiHarness } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { captureLogs } from "@test/logs"
import { and, eq, like, ne, sql } from "drizzle-orm"
import { account, passkey, session, user, verification } from "@/core/db/schema/auth"
import { userSignIn } from "@/core/db/schema/user-sign-in"
import { createChoir, placeSinger } from "@/features/org-structure"
import { totp } from "../../../../../../e2e/totp"

const database = await createTestDatabase()

function invitee(name = "Invited Ines") {
  return { name, email: `${crypto.randomUUID()}@example.test` }
}

describeWithDatabase("User administration over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)

  async function signedInClient(options?: Parameters<typeof h.signedIn>[0]) {
    const signedIn = await h.signedIn(options)
    return { ...signedIn, client: h.client(signedIn.cookie) }
  }

  async function listed(admin: ReturnType<typeof h.client>, userId: string) {
    return (await listUsers({ client: admin })).data?.items.find((item) => item.id === userId)
  }

  /** How many password links Better Auth has stored for this User. */
  async function activationLinks(email: string) {
    const [target] = await h.db.select({ id: user.id }).from(user).where(eq(user.email, email))
    if (!target) return 0
    return h.db.$count(
      verification,
      and(eq(verification.value, target.id), like(verification.identifier, "reset-password:%"))
    )
  }

  test("lists every User to an Admin", async () => {
    const admin = await signedInClient({ role: "admin" })
    const member = await h.createMember({ name: "Listed Lisa" })

    expect(await listed(admin.client, member.id)).toMatchObject({
      name: "Listed Lisa",
      email: member.email,
      hasPassword: true,
      deactivated: false
    })
  })

  describe("last sign-in", () => {
    async function lastSignInReader() {
      const admin = await signedInClient({ role: "admin" })
      return async (userId: string) => {
        const row = await listed(admin.client, userId)
        return { at: row?.lastSignedInAt, never: row?.neverSignedIn }
      }
    }

    test("is never, unknown from before recording began, or the time", async () => {
      const lastSignIn = await lastSignInReader()
      const member = await h.createMember()
      expect(await lastSignIn(member.id)).toEqual({ at: null, never: true })
      await h.db.insert(userSignIn).values({ userId: member.id })
      expect(await lastSignIn(member.id)).toEqual({ at: null, never: false })
      await h.signIn(member)
      expect(await lastSignIn(member.id)).toEqual({ at: expect.stringMatching(/Z$/), never: false })
    })

    test("advances only when the User signs in, and survives signing out", async () => {
      const lastSignIn = await lastSignInReader()
      const { member, cookie } = await h.signedIn()
      const first = await lastSignIn(member.id)

      const almostExpired = new Date(Date.now() + 60_000)
      await h.db.update(session).set({ expiresAt: almostExpired }).where(eq(session.userId, member.id))
      await h.request("/api/auth/get-session?disableCookieCache=true", { cookie })
      const [renewed] = await h.db.select().from(session).where(eq(session.userId, member.id))
      expect(renewed?.expiresAt.getTime()).toBeGreaterThan(almostExpired.getTime())

      const withTotp = await h.enableTotp(cookie)
      await h.request("/api/auth/sign-out", { body: {}, cookie: withTotp.cookie })
      await h.request("/api/auth/sign-in/email", { body: { email: member.email, password: "wrong-password" } })
      expect(await lastSignIn(member.id)).toEqual(first)
    })

    test("a failed write is logged and never stops the sign-in", async () => {
      const member = await h.createMember()
      await h.db.execute(sql`alter table user_sign_in rename to user_sign_in_unavailable`)
      try {
        using logs = captureLogs()
        await h.signIn(member)
        expect(logs.warn).toHaveBeenCalledWith("auth.sign_in_record_failed", { err: expect.anything() })
      } finally {
        await h.db.execute(sql`alter table user_sign_in_unavailable rename to user_sign_in`)
      }
    })
  })

  test("edits the organisation join date independently of account creation and choir history", async () => {
    const admin = await signedInClient({ role: "admin" })
    const target = await h.createMember()
    const path = { userId: target.id }
    const profilePath = { memberId: target.id }
    const details = { name: target.name, email: target.email }
    const [before] = await h.db.select({ createdAt: user.createdAt }).from(user).where(eq(user.id, target.id))
    expect((await listed(admin.client, target.id))?.joinedAt).toBe(stockholmToday())
    const choir = await createChoir(h.db, {
      name: `MK ${crypto.randomUUID()}`,
      sections: [{ voice: "T1" }, { voice: "T2" }, { voice: "B1" }, { voice: "B2" }]
    })
    if (!choir.success) throw new Error(choir.error)
    const placed = await placeSinger(h.db, {
      userId: target.id,
      choirId: choir.data.choirId,
      voice: "B1",
      startDate: "2024-09-10"
    })
    expect(placed.success).toBe(true)
    expect((await listed(admin.client, target.id))?.joinedAt).toBe(stockholmToday())
    const original = (await getMemberHistory({ client: admin.client, path: profilePath })).data
    if (!original) throw new Error("Missing member history")
    expect(original.joinedAt).toBe(stockholmToday())

    const change = (joinedAt?: string) =>
      updateUserDetails({ client: admin.client, path, body: { ...details, joinedAt } })
    expect((await change("2020-02-30")).response?.status).toBe(400)
    expect((await change("2022-08-15")).response?.status).toBe(204)
    expect((await listed(admin.client, target.id))?.joinedAt).toBe("2022-08-15")
    expect((await getMemberHistory({ client: admin.client, path: profilePath })).data).toEqual({
      ...original,
      joinedAt: "2022-08-15"
    })
    expect((await change()).response?.status).toBe(204)
    expect((await listed(admin.client, target.id))?.joinedAt).toBe("2022-08-15")
    expect(await h.db.select({ createdAt: user.createdAt }).from(user).where(eq(user.id, target.id))).toEqual([before])
  })

  test("refuses every operation to an ordinary member and to a signed-out caller", async () => {
    const member = await signedInClient()
    const target = await h.createMember()
    const path = { userId: target.id }

    for (const [client, status] of [
      [member.client, 403],
      [h.client(), 401]
    ] as const) {
      const calls = [
        listUsers({ client }),
        inviteUser({ client, body: invitee() }),
        findExistingUserEmails({ client, body: { emails: [target.email] } }),
        importUsers({ client, body: { users: [{ row: 2, ...invitee() }] } }),
        reactivateUser({ client, path }),
        deactivateUser({ client, path }),
        eraseUser({ client, path, body: { confirmation: `delete ${target.name}` } }),
        resendInvitation({ client, path }),
        resetTwoFactor({ client, path }),
        changeUserRoles({ client, path, body: { roles: ["user", "admin"] } }),
        updateUserDetails({ client, path, body: invitee() })
      ]
      for (const call of calls) expect((await call).response?.status).toBe(status)
    }
    const [row] = await h.db.select().from(user).where(eq(user.id, target.id))
    expect(row).toMatchObject({ role: "user", banned: false })
  })

  test("corrects registered details without changing identity or credentials; only a new email loses verification", async () => {
    const admin = await signedInClient({ role: "admin" })
    const target = await signedInClient()
    const path = { userId: target.member.id }
    const formerEmail = target.member.email
    await h.db.update(user).set({ emailVerified: true }).where(eq(user.id, target.member.id))
    await h.db.insert(passkey).values({
      id: crypto.randomUUID(),
      publicKey: "test-public-key",
      userId: target.member.id,
      credentialID: crypto.randomUUID(),
      counter: 0,
      deviceType: "singleDevice",
      backedUp: false
    })
    const before = await h.db.select().from(account).where(eq(account.userId, target.member.id))
    const passkeys = await h.db.select().from(passkey).where(eq(passkey.userId, target.member.id))
    const sessions = await h.db.select({ id: session.id }).from(session).where(eq(session.userId, target.member.id))

    expect((await h.request("/api/auth/request-password-reset", { body: { email: formerEmail } })).status).toBe(200)
    const resetUrl = h.mail.findLast(({ kind, to }) => kind === "sendResetPassword" && to === formerEmail)?.url
    expect(resetUrl).toBeString()
    const resetToken = new URL(resetUrl ?? "").pathname.split("/").at(-1)
    const resetIdentifier = `reset-password:${resetToken}`

    // Email verification is a signed link; issuance is for unverified addresses.
    await h.db.update(user).set({ emailVerified: false }).where(eq(user.id, target.member.id))
    await h.auth.api.sendVerificationEmail({ body: { email: formerEmail } })
    const formerVerification = new URL(
      h.mail.findLast(({ kind, to }) => kind === "sendVerificationEmail" && to === formerEmail)?.url ?? ""
    )
    await h.db.update(user).set({ emailVerified: true }).where(eq(user.id, target.member.id))

    const name = "Corrected Name"
    expect(
      (
        await updateUserDetails({
          client: admin.client,
          path,
          body: { name, email: formerEmail.toUpperCase() }
        })
      ).response?.status
    ).toBe(204)
    expect(await listed(admin.client, target.member.id)).toMatchObject({
      name,
      emailVerified: true
    })
    expect(await h.db.select().from(verification).where(eq(verification.identifier, resetIdentifier))).toHaveLength(1)

    const email = invitee().email
    const unrelatedIdentifier = `reset-password:${crypto.randomUUID()}`
    await h.db.insert(verification).values({
      id: crypto.randomUUID(),
      identifier: unrelatedIdentifier,
      value: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 60000)
    })
    const mailCount = h.mail.length
    expect(
      (
        await updateUserDetails({
          client: admin.client,
          path,
          body: { name: " Corrected Again ", email: ` ${email.toUpperCase()} ` }
        })
      ).response?.status
    ).toBe(204)
    expect(await listed(admin.client, target.member.id)).toMatchObject({
      id: target.member.id,
      name: "Corrected Again",
      email,
      emailVerified: false,
      hasPassword: true
    })
    expect(await h.db.select().from(account).where(eq(account.userId, target.member.id))).toEqual(before)
    expect(await h.db.select().from(passkey).where(eq(passkey.userId, target.member.id))).toEqual(passkeys)
    expect(await h.db.select({ id: session.id }).from(session).where(eq(session.userId, target.member.id))).toEqual(
      sessions
    )
    expect(await h.db.select().from(verification).where(eq(verification.identifier, resetIdentifier))).toHaveLength(0)
    expect(await h.db.select().from(verification).where(eq(verification.identifier, unrelatedIdentifier))).toHaveLength(
      1
    )
    expect(h.mail).toHaveLength(mailCount)

    expect(
      (
        await h.request("/api/auth/reset-password", {
          body: { token: resetToken, newPassword: "new-password-not-authorized" }
        })
      ).status
    ).toBe(400)
    const refused = await h.request(formerVerification.pathname + formerVerification.search)
    expect(refused.status).toBe(302)
    expect(
      new URL(refused.headers.get("location") ?? "", "http://localhost:3101").searchParams.get("error")
    ).toBeTruthy()
    expect(await listed(admin.client, target.member.id)).toMatchObject({ email, emailVerified: false })

    const requested = await h.request("/api/auth/send-verification-email", { body: { email } })
    expect(requested.status).toBe(200)
    const link = new URL(h.mail.at(-1)?.url ?? "")
    const verified = await h.request(link.pathname + link.search)
    expect(verified.status).toBe(302)
    expect(await listed(admin.client, target.member.id)).toMatchObject({
      emailVerified: true
    })
    await h.request("/api/auth/sign-out", { method: "POST", cookie: target.cookie })
    expect((await h.signIn({ ...target.member, email })).response?.status).toBe(200)
  }, 15000)

  test("does not inherit password or verification links when an email address is corrected", async () => {
    const admin = await signedInClient({ role: "admin" })
    const former = invitee()
    const corrected = invitee()
    const target = await inviteUser({ client: admin.client, body: former })
    const previous = await inviteUser({ client: admin.client, body: corrected })
    expect(target.response?.status).toBe(201)
    expect(previous.response?.status).toBe(201)
    const targetId = target.data?.id ?? ""
    const previousId = previous.data?.id ?? ""

    const invitations = [former.email, corrected.email].map((address) => {
      const url = h.mail.findLast(({ kind, to }) => kind === "sendResetPassword" && to === address)?.url
      expect(url).toBeString()
      return new URL(url ?? "")
    })
    await h.auth.api.sendVerificationEmail({ body: { email: corrected.email } })
    const oldVerification = new URL(
      h.mail.findLast(({ kind, to }) => kind === "sendVerificationEmail" && to === corrected.email)?.url ?? ""
    )
    expect(await activationLinks(former.email)).toBe(1)

    // Make the corrected address available while keeping its outstanding Better Auth proofs.
    await h.db.delete(user).where(eq(user.id, previousId))

    expect(
      (
        await updateUserDetails({
          client: admin.client,
          path: { userId: targetId },
          body: corrected
        })
      ).response?.status
    ).toBe(204)
    for (const invitation of invitations) {
      const token = invitation.pathname.split("/").at(-1)
      const refused = await h.request("/api/auth/reset-password", {
        body: { token, newPassword: "not-their-password" }
      })
      expect(refused.status).toBe(400)
    }
    const refusedVerification = await h.request(oldVerification.pathname + oldVerification.search)
    expect(refusedVerification.status).toBe(302)
    expect(
      new URL(refusedVerification.headers.get("location") ?? "", "http://localhost:3101").searchParams.get("error")
    ).toBe("INVALID_TOKEN")
    expect(await activationLinks(former.email)).toBe(0)
    expect(await activationLinks(corrected.email)).toBe(0)
    expect(await listed(admin.client, targetId)).toMatchObject({
      id: targetId,
      email: corrected.email,
      emailVerified: false,
      hasPassword: false
    })
    expect((await resendInvitation({ client: admin.client, path: { userId: targetId } })).response?.status).toBe(204)
    expect(await activationLinks(corrected.email)).toBe(1)
  })

  test("refuses duplicate or malformed corrections and missing Users", async () => {
    const admin = await signedInClient({ role: "admin" })
    const target = await signedInClient()
    const taken = await h.createMember()
    const path = { userId: target.member.id }
    const duplicate = await updateUserDetails({
      client: admin.client,
      path,
      body: { name: "Not saved", email: taken.email.toUpperCase() }
    })
    expect(duplicate.response?.status).toBe(409)
    expect(duplicate.error).toEqual({ code: "EMAIL_EXISTS" })
    expect(
      (await updateUserDetails({ client: admin.client, path, body: { name: " ", email: "invalid" } })).response?.status
    ).toBe(400)
    expect(
      (await updateUserDetails({ client: admin.client, path: { userId: crypto.randomUUID() }, body: invitee() }))
        .response?.status
    ).toBe(404)
    expect(await listed(admin.client, target.member.id)).toMatchObject({
      name: target.member.name,
      email: target.member.email
    })
  })

  test("invites a User, who has no password until activation, and stores their activation link", async () => {
    const admin = await signedInClient({ role: "admin" })
    const input = invitee()

    const invited = await inviteUser({
      client: admin.client,
      body: { name: ` ${input.name} `, email: input.email.toUpperCase() }
    })

    expect(invited.response?.status).toBe(201)
    expect(invited.data).toMatchObject({ delivery: "sent" })
    expect(await listed(admin.client, invited.data?.id ?? "")).toMatchObject({
      name: input.name,
      email: input.email,
      hasPassword: false,
      role: "user"
    })
    expect(await activationLinks(input.email)).toBe(1)
  })

  test("refuses a taken email and answers malformed input with the field that failed", async () => {
    const admin = await signedInClient({ role: "admin" })
    const taken = await h.createMember()

    const again = await inviteUser({ client: admin.client, body: { name: "Taken", email: taken.email.toUpperCase() } })
    expect(again.response?.status).toBe(409)
    expect(again.error).toEqual({ code: "EMAIL_EXISTS" })

    for (const [body, field, issue] of [
      [{ name: " ", email: invitee().email }, "name", "validation.required"],
      [{ name: "No Mail", email: "" }, "email", "validation.required"],
      [{ name: "Bad Mail", email: "not-an-email" }, "email", "validation.invalidEmail"]
    ] as const) {
      const refused = await inviteUser({ client: admin.client, body })
      expect(refused.response?.status).toBe(400)
      expect(refused.error).toMatchObject({ code: "VALIDATION_FAILED", issues: [{ path: [field], code: issue }] })
    }
  })

  test("resends an invitation until the User has set a password", async () => {
    const admin = await signedInClient({ role: "admin" })
    const input = invitee()
    const userId = (await inviteUser({ client: admin.client, body: input })).data?.id ?? ""

    const resent = await resendInvitation({ client: admin.client, path: { userId } })
    expect(resent.response?.status).toBe(204)
    expect(await activationLinks(input.email)).toBe(2)

    const activated = await h.createMember()
    const refused = await resendInvitation({ client: admin.client, path: { userId: activated.id } })
    expect(refused.response?.status).toBe(409)
    expect(refused.error).toEqual({ code: "ALREADY_ACTIVATED" })
  })

  test("finds the emails of an import that are already taken, whatever their case", async () => {
    const admin = await signedInClient({ role: "admin" })
    const taken = await h.createMember()

    const existing = await findExistingUserEmails({
      client: admin.client,
      body: { emails: [` ${taken.email.toUpperCase()} `, "nobody@example.test", ""] }
    })

    expect(existing.data).toEqual({ emails: [taken.email] })
  })

  test("imports the reviewed rows and reports the ones whose email is taken", async () => {
    const admin = await signedInClient({ role: "admin" })
    const taken = await h.createMember()
    const fresh = invitee("Imported Ida")

    const imported = await importUsers({
      client: admin.client,
      body: {
        users: [
          { row: 2, ...fresh },
          { row: 3, name: "Taken Tom", email: taken.email }
        ]
      }
    })

    expect(imported.data).toEqual({
      created: [{ row: 2, ...fresh }],
      emailFailed: [],
      failed: [{ row: 3, error: "EMAIL_EXISTS" }]
    })
    expect(await activationLinks(fresh.email)).toBe(1)
  })

  test("refuses an import that is empty, too long or has a malformed row, creating nobody", async () => {
    const admin = await signedInClient({ role: "admin" })
    const valid = invitee()

    for (const users of [
      [],
      Array.from({ length: 51 }, (_, index) => ({ row: index + 2, ...invitee() })),
      [
        { row: 2, ...valid },
        { row: 3, name: "Bad", email: "nope" }
      ]
    ]) {
      const refused = await importUsers({ client: admin.client, body: { users } })
      expect(refused.response?.status).toBe(400)
      expect(refused.error).toMatchObject({ code: "VALIDATION_FAILED" })
    }
    const existing = await findExistingUserEmails({ client: admin.client, body: { emails: [valid.email] } })
    expect(existing.data).toEqual({ emails: [] })
  })

  test("deactivation signs a User out on their next request, and activation lets them back", async () => {
    const admin = await signedInClient({ role: "admin" })
    const member = await signedInClient({ name: "Leaving Leo" })
    const path = { userId: member.member.id }
    using logs = captureLogs()

    expect((await deactivateUser({ client: admin.client, path })).response?.status).toBe(204)
    expect((await getCurrentCapabilities({ client: member.client })).response?.status).toBe(401)
    const again = await deactivateUser({ client: admin.client, path })
    expect(again.response?.status).toBe(409)
    expect(again.error).toEqual({ code: "ALREADY_DEACTIVATED" })

    expect((await reactivateUser({ client: admin.client, path })).response?.status).toBe(204)
    expect((await reactivateUser({ client: admin.client, path })).error).toEqual({ code: "NOT_DEACTIVATED" })
    // Each change is logged once, and refused commands aren't.
    const ids = { userId: member.member.id, actorId: admin.member.id }
    expect(logs.audit.mock.calls).toEqual([
      ["user.deactivated", ids],
      ["user.activated", ids]
    ])
    expect((await h.signIn(member.member)).response?.status).toBe(200)
  })

  test("erases only a deactivated User, after their name has been typed back", async () => {
    const admin = await signedInClient({ role: "admin" })
    const target = await h.createMember({ name: "Gone Gustav" })
    const path = { userId: target.id }
    const confirmed = { confirmation: "delete Gone Gustav" }

    const legacyDelete = await h.request("/api/auth/admin/remove-user", {
      cookie: admin.cookie,
      body: { userId: target.id }
    })
    expect(legacyDelete.status).toBe(404)

    expect((await eraseUser({ client: admin.client, path, body: confirmed })).error).toEqual({
      code: "DEACTIVATE_FIRST"
    })
    await deactivateUser({ client: admin.client, path })
    for (const body of [{}, { confirmation: "delete Gustav" }]) {
      const mistyped = await eraseUser({ client: admin.client, path, body })
      expect(mistyped.response?.status).toBe(409)
      expect(mistyped.error).toEqual({ code: "CONFIRMATION_MISMATCH" })
    }
    expect(await listed(admin.client, target.id)).toBeDefined()

    expect((await eraseUser({ client: admin.client, path, body: confirmed })).response?.status).toBe(204)
    expect(await listed(admin.client, target.id)).toBeUndefined()
  })

  test("a failed erasure leaves the User and their credentials intact", async () => {
    const admin = await signedInClient({ role: "admin" })
    const target = await h.createMember({ name: "Protected Petra" })
    const path = { userId: target.id }
    expect((await deactivateUser({ client: admin.client, path })).response?.status).toBe(204)

    using logs = captureLogs()
    await h.db.execute(sql`create table erasure_blocker (user_id text references "user"(id) on delete restrict)`)
    try {
      await h.db.execute(sql`insert into erasure_blocker values (${target.id})`)
      const erased = await eraseUser({
        client: admin.client,
        path,
        body: { confirmation: `delete ${target.name}` }
      })

      expect(erased.response?.status).toBe(500)
      expect(logs.error).toHaveBeenCalledWith("admin.users.erase-failed", expect.anything())
      expect(await listed(admin.client, target.id)).toMatchObject({ deactivated: true, hasPassword: true })
    } finally {
      await h.db.execute(sql`drop table erasure_blocker`)
    }
  })

  test("answers a command on a missing User with USER_NOT_FOUND", async () => {
    const admin = await signedInClient({ role: "admin" })
    const path = { userId: "no-such-user" }

    for (const call of [
      reactivateUser({ client: admin.client, path }),
      deactivateUser({ client: admin.client, path }),
      eraseUser({ client: admin.client, path, body: {} }),
      resendInvitation({ client: admin.client, path }),
      resetTwoFactor({ client: admin.client, path }),
      changeUserRoles({ client: admin.client, path, body: { roles: ["user"] } })
    ]) {
      const answered = await call
      expect(answered.response?.status).toBe(404)
      expect(answered.error).toEqual({ code: "USER_NOT_FOUND" })
    }
  })

  test("keeps an Admin from deactivating, erasing or changing the role of their own account", async () => {
    const admin = await signedInClient({ role: "admin", name: "Self Sara" })
    const path = { userId: admin.member.id }

    for (const call of [
      deactivateUser({ client: admin.client, path }),
      eraseUser({ client: admin.client, path, body: { confirmation: "delete Self Sara" } }),
      resetTwoFactor({ client: admin.client, path }),
      changeUserRoles({ client: admin.client, path, body: { roles: ["user"] } })
    ]) {
      const refused = await call
      expect(refused.response?.status).toBe(409)
      expect(refused.error).toEqual({ code: "CANNOT_CHANGE_SELF" })
    }
    expect((await listUsers({ client: admin.client })).response?.status).toBe(200)
  })

  test("resets two-factor sign-in, after which the password is enough on every device", async () => {
    const admin = await signedInClient({ role: "admin" })
    const { member, cookie, secret } = await h.signedInWithTotp()
    const path = { userId: member.id }
    const lastSignIn = async () => (await listed(admin.client, member.id))?.lastSignedInAt
    const initial = await lastSignIn()
    const challenge = await h.signIn(member)
    expect(await lastSignIn()).toBe(initial)
    const trusted = await h.request("/api/auth/two-factor/verify-totp", {
      body: { code: totp(secret), trustDevice: true },
      cookie: challenge.cookie
    })
    expect(trusted.status).toBe(200)
    expect(Date.parse((await lastSignIn()) ?? "")).toBeGreaterThan(Date.parse(initial ?? ""))
    expect(await listed(admin.client, member.id)).toMatchObject({ twoFactorEnabled: true })
    using logs = captureLogs()

    expect((await resetTwoFactor({ client: admin.client, path })).response?.status).toBe(204)

    expect(logs.audit).toHaveBeenCalledWith("user.two_factor_reset", { userId: member.id, actorId: admin.member.id })
    expect(await listed(admin.client, member.id)).toMatchObject({ twoFactorEnabled: false })
    expect((await h.request("/api/v1/me", { cookie })).status).toBe(401)
    expect(await h.db.$count(verification, eq(verification.value, member.id))).toBe(0)
    const { cookie: again } = await h.signIn(member)
    expect((await h.request("/api/v1/me", { cookie: again })).status).toBe(200)

    const repeated = await resetTwoFactor({ client: admin.client, path })
    expect(repeated.response?.status).toBe(409)
    expect(repeated.error).toEqual({ code: "TWO_FACTOR_NOT_ENABLED" })
  })

  test("sets a User's roles, always keeping the member role, from their next request", async () => {
    const admin = await signedInClient({ role: "admin" })
    const member = await signedInClient()
    const path = { userId: member.member.id }

    const promoted = await changeUserRoles({ client: admin.client, path, body: { roles: ["admin"] } })
    expect(promoted.response?.status).toBe(204)
    expect((await listed(admin.client, path.userId))?.role).toBe("user,admin")
    expect((await listUsers({ client: member.client })).response?.status).toBe(200)

    await changeUserRoles({ client: admin.client, path, body: { roles: ["user"] } })
    expect((await listUsers({ client: member.client })).response?.status).toBe(403)
  })

  /**
   * Only an Admin may call these, and never on themself, so another Admin remains unless the
   * caller loses the role while the request runs. Each test makes that happen: it takes the
   * caller's authority away right after the API has established it.
   */
  describe("the final remaining Admin", () => {
    let demote: string | undefined
    const racing = createApiHarness(t, {
      override: (host) => ({
        ...host,
        resolveRequest: async (...args) => {
          const resolved = await host.resolveRequest(...args)
          if (demote) await t.db.update(user).set({ role: "user" }).where(eq(user.id, demote))
          demote = undefined
          return resolved
        }
      })
    })

    /** The caller, an Admin about to lose the role, and the only other Admin there is. */
    async function onlyTwoAdmins() {
      await t.db.update(user).set({ role: "user" }).where(ne(user.role, "user"))
      const caller = await racing.signedIn({ role: "admin" })
      const last = await racing.createMember({ role: "admin", name: "Last Lena" })
      demote = caller.member.id
      return { client: racing.client(caller.cookie), path: { userId: last.id } }
    }

    async function stored(userId: string) {
      const [row] = await t.db.select().from(user).where(eq(user.id, userId))
      return row
    }

    test("cannot be deactivated", async () => {
      const { client, path } = await onlyTwoAdmins()
      const refused = await deactivateUser({ client, path })
      expect(refused.response?.status).toBe(409)
      expect(refused.error).toEqual({ code: "LAST_ADMIN" })
      expect(await stored(path.userId)).toMatchObject({ banned: false })
    })

    test("cannot be demoted", async () => {
      const { client, path } = await onlyTwoAdmins()
      const refused = await changeUserRoles({ client, path, body: { roles: ["user"] } })
      expect(refused.error).toEqual({ code: "LAST_ADMIN" })
      expect(await stored(path.userId)).toMatchObject({ role: "admin" })
    })

    test("cannot be erased, even while deactivated", async () => {
      const { client, path } = await onlyTwoAdmins()
      await t.db.update(user).set({ banned: true }).where(eq(user.id, path.userId))
      const refused = await eraseUser({ client, path, body: { confirmation: "delete Last Lena" } })
      expect(refused.error).toEqual({ code: "LAST_ADMIN" })
      expect(await stored(path.userId)).toBeDefined()
    })

    test("is not replaced by a deactivated Admin", async () => {
      const { client, path } = await onlyTwoAdmins()
      const deactivated = await racing.createMember({ role: "admin" })
      await t.db.update(user).set({ banned: true }).where(eq(user.id, deactivated.id))
      const refused = await changeUserRoles({ client, path, body: { roles: ["user"] } })
      expect(refused.error).toEqual({ code: "LAST_ADMIN" })
    })
  })

  test("does not report a User as created when Better Auth refuses to create them", async () => {
    using logs = captureLogs()
    const failing = createApiHarness(t, {
      override: (host) => ({
        ...host,
        auth: {
          ...host.auth,
          api: {
            ...host.auth.api,
            createUser: (async () => {
              throw new Error("account creation unavailable")
            }) as never
          }
        }
      })
    })
    const { cookie } = await failing.signedIn({ role: "admin" })
    const client = failing.client(cookie)
    const input = invitee()

    const invited = await inviteUser({ client, body: input })
    expect(invited.response?.status).toBe(500)
    expect(invited.error).toEqual({ code: "UNAVAILABLE" })
    expect((await listUsers({ client })).data?.items.some(({ email }) => email === input.email)).toBe(false)
    expect(await activationLinks(input.email)).toBe(0)
    expect(logs.error).toHaveBeenCalledWith("admin.users.create-failed", expect.anything())
  })

  describe("when the invitation email cannot be sent", () => {
    const failing = createApiHarness(t, {
      override: (host) => ({
        ...host,
        auth: {
          ...host.auth,
          api: {
            ...host.auth.api,
            requestPasswordReset: (async () => {
              throw new Error("smtp unavailable")
            }) as never
          }
        }
      })
    })

    async function failingAdmin() {
      const caller = await failing.signedIn({ role: "admin" })
      return failing.client(caller.cookie)
    }

    test("reports the User as created and logs their ID", async () => {
      using logs = captureLogs()
      const client = await failingAdmin()
      const input = invitee()

      const invited = await inviteUser({ client, body: input })

      expect(invited.response?.status).toBe(201)
      expect(invited.data).toMatchObject({ delivery: "email-failed" })
      expect(await listed(client, invited.data?.id ?? "")).toMatchObject({ email: input.email })
      expect(logs.error).toHaveBeenCalledWith(
        "admin.users.invite-dispatch-failed",
        expect.objectContaining({ userId: invited.data?.id })
      )
    })

    test("reports an imported row as created but not sent", async () => {
      using logs = captureLogs()
      const client = await failingAdmin()
      const row = { row: 2, ...invitee() }

      const imported = await importUsers({ client, body: { users: [row] } })

      expect(imported.data).toEqual({ created: [], emailFailed: [row], failed: [] })
      expect(logs.error).toHaveBeenCalledWith("admin.users.invite-dispatch-failed", expect.anything())
    })

    test("answers a resend with UNAVAILABLE and logs the invitee's ID", async () => {
      using logs = captureLogs()
      const client = await failingAdmin()
      const input = invitee()
      const userId = (await inviteUser({ client, body: input })).data?.id ?? ""

      const resent = await resendInvitation({ client, path: { userId } })

      expect(resent.response?.status).toBe(500)
      expect(resent.error).toEqual({ code: "UNAVAILABLE" })
      expect(logs.error).toHaveBeenLastCalledWith(
        "admin.users.invite-dispatch-failed",
        expect.objectContaining({ userId })
      )
    })
  })
})
