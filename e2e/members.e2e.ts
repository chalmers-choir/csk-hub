import { expect } from "@playwright/test"
import { E2E_ORIGIN } from "./fixtures"
import { addSection, fixtures, holdBack, primaryNavigation, signIn, sql } from "./support"
import { test } from "./user-fixtures"

const { alto, tenor, admin } = fixtures

// Sign-in is rate limited in the stack, so each journey covers what one sign-in can.
test("a member searches the directory and opens another member's profile", { tag: "@smoke" }, async ({ page }) => {
  await signIn(page, alto)
  await primaryNavigation(page).getByRole("link", { name: "Members", exact: true }).click()
  const heading = page.getByRole("heading", { level: 1 })
  await expect(heading).toHaveText(/^Members \([\d,]+\)$/)

  await page.getByLabel("Find a member").fill("nobody-by-this-name")
  await expect(page.getByText("No members match your search.")).toBeVisible()
  await expect(heading).toHaveText("Members (0)")
  await page.getByLabel("Find a member").clear()
  await expect(page).toHaveURL(/\/members$/)

  await page.getByLabel("Find a member").fill(tenor.name)
  await expect(page).toHaveURL(/\/members\?query=Tenor\+Tor$/)
  await page.getByRole("button", { name: "Tiles" }).click()
  await expect(page.getByRole("button", { name: "Tiles" })).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "Roster" }).click()
  // By address: a stack that ran the journeys before holds earlier runs' members of the same name.
  const result = page.locator(`a[href="/members/${tenor.id}"]`)
  await expect(result).toContainText(tenor.name)
  await result.click()

  await expect(page).toHaveURL(new RegExp(`/members/${tenor.id}$`))
  await expect(page.getByRole("heading", { level: 1, name: tenor.name })).toBeVisible()
  await expect(page.getByText(`@${tenor.username}`)).toBeVisible()
  await expect(page.getByText(tenor.email)).toHaveCount(0)

  // Every member reads another's history, but only Admins correct it.
  await page.getByRole("link", { name: /View history/ }).click()
  await expect(page).toHaveURL(new RegExp(`/members/${tenor.id}/history$`))
  await expect(page.getByRole("heading", { level: 1, name: tenor.name })).toBeVisible()
  await expect(page.getByRole("button", { name: "Edit history" })).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Joined CSK", exact: true })).toHaveCount(1)
  const milestone = page.getByRole("main").locator(":scope > :last-child > :last-child")
  await expect(milestone).toContainText("Joined CSK")
  await expect(milestone.locator("time")).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}$/)
  await page.getByRole("link", { name: "Back to profile" }).click()
  await expect(page).toHaveURL(new RegExp(`/members/${tenor.id}$`))
})

test("a profile opens from the directory with the name it already has", async ({ page }) => {
  await signIn(page, alto)
  await page.goto(`/members?query=${tenor.username}`)
  const answer = await holdBack(page, `/api/v1/members/${tenor.id}`)
  await page.locator(`a[href="/members/${tenor.id}"]`).click()
  await expect(page.getByRole("heading", { level: 1, name: tenor.name })).toBeVisible()
  await expect(page).toHaveTitle(new RegExp(tenor.name))
  const message = page.getByRole("main").getByRole("button", { name: "Message" })
  await expect(message).toHaveCount(0)
  answer()
  await expect(message).toBeVisible()
})

test("the signed-in member's picture is already shown while their profile and history load", async ({
  page,
  users
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const first = await users.create("Pending picture Pia")
  const next = await users.create("Pending picture Pelle")
  const firstPath = `/api/v1/members/${first.id}/avatar/${crypto.randomUUID()}`
  const nextPath = `/api/v1/members/${next.id}/avatar/${crypto.randomUUID()}`
  await sql('update "user" set image = $1 where id = $2', [`${E2E_ORIGIN}${firstPath}`, first.id])
  await sql('update "user" set image = $1 where id = $2', [`${E2E_ORIGIN}${nextPath}`, next.id])
  const requestedVariants: string[] = []
  await page.route(
    (url) => url.pathname === firstPath || url.pathname === nextPath,
    async (route) => {
      requestedVariants.push(new URL(route.request().url()).search)
      await route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="purple"/></svg>'
      })
    }
  )

  for (const [member, path] of [
    [first, firstPath],
    [next, nextPath]
  ] as const) {
    // Install the gates before login, so speculative navigation cannot fill the caches first.
    const releaseProfile = await holdBack(page, `/api/v1/members/${member.id}`)
    const releaseHistory = await holdBack(page, `/api/v1/members/${member.id}/history`)
    await signIn(page, member)
    const account = page.getByRole("button", { name: "My account", exact: true })
    const accountImage = account.locator("img")
    await expect(accountImage).toBeVisible()
    await expect(accountImage).toHaveAttribute("src", `${E2E_ORIGIN}${path}?size=small`)
    await account.click()
    await page.getByRole("link", { name: "My account", exact: true }).click()
    const pending = page.locator('main[aria-busy="true"]')
    await expect(pending.getByRole("heading", { level: 1, name: member.name })).toBeVisible()
    await expect(pending.locator("img")).toBeVisible()
    await expect(pending.locator("img")).toHaveAttribute("src", `${E2E_ORIGIN}${path}?size=small`)
    await expect(pending.getByRole("button", { name: "View profile picture" })).toHaveCount(0)
    if (member.id === next.id) await expect(pending.getByText(first.name, { exact: true })).toHaveCount(0)
    releaseProfile()
    releaseHistory()
    const picture = page.getByRole("button", { name: "View profile picture" })
    await expect(picture).toBeEnabled()
    await expect(picture.locator("img")).toHaveAttribute("src", `${E2E_ORIGIN}${path}?size=small`)
    await expect(page.getByRole("main").getByText(`@${member.username}`, { exact: true })).toBeVisible()
    await account.click()
    await page.getByRole("button", { name: "Logout" }).click()
    await expect(page).toHaveURL(/\/login$/)
    await expect(page.locator(`img[src*="${path}"]`)).toHaveCount(0)
  }
  expect(requestedVariants.length).toBeGreaterThan(0)
  expect(new Set(requestedVariants)).toEqual(new Set(["?size=small"]))
})

test("a profile keeps a neutral thumbnail while loading and the small photo while full-size zoom loads or fails", async ({
  page,
  users
}) => {
  const member = await users.create("Picture zoom")
  const path = `/api/v1/members/${member.id}/avatar/${crypto.randomUUID()}`
  const fullUrl = `${E2E_ORIGIN}${path}`
  const thumbnailUrl = `${fullUrl}?size=small`
  await sql('update "user" set image = $1 where id = $2', [fullUrl, member.id])
  const smallGate = Promise.withResolvers<void>()
  let fullGate = Promise.withResolvers<void>()
  let failFull = true
  const variants: string[] = []
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      const variant = new URL(route.request().url()).search
      variants.push(variant)
      if (variant) await smallGate.promise
      else {
        await fullGate.promise
        if (failFull) return route.fulfill({ status: 404, body: "" })
      }
      await route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="purple"/></svg>'
      })
    }
  )
  const releaseProfile = await holdBack(page, `/api/v1/members/${member.id}`)
  try {
    await signIn(page, member)
    const account = page.getByRole("button", { name: "My account", exact: true })
    await expect(account.locator("img")).toHaveAttribute("src", thumbnailUrl)
    await expect(account.locator('[data-slot="avatar-fallback"]')).toHaveCount(0)
    await account.click()
    await page.getByRole("link", { name: "My account", exact: true }).click()
    const pending = page.locator('main[aria-busy="true"]')
    await expect(pending.locator("img")).toHaveAttribute("src", thumbnailUrl)
    await expect(pending.locator('[data-slot="avatar-fallback"]')).toHaveCount(0)
    releaseProfile()
    const picture = page.getByRole("button", { name: "View profile picture" })
    await expect(picture.locator("img")).toHaveAttribute("src", thumbnailUrl)
    await expect(picture).toBeDisabled()
    await expect(picture.locator('[data-slot="avatar-fallback"]')).toHaveCount(0)
    expect(new Set(variants)).toEqual(new Set(["?size=small"]))
    smallGate.resolve()
    await expect(picture).toBeEnabled()

    for (const fails of [true, false]) {
      failFull = fails
      fullGate = Promise.withResolvers<void>()
      await picture.click()
      const dialog = page.getByRole("dialog", { name: member.name })
      const thumb = dialog.locator("img:not([data-avatar-full])")
      const full = dialog.locator("img[data-avatar-full]")
      await expect(thumb).toHaveAttribute("src", thumbnailUrl)
      await expect
        .poll(() => thumb.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0))
        .toBe(true)
      await expect(full).toHaveAttribute("src", fullUrl)
      await expect(full).toHaveCSS("opacity", "0")
      fullGate.resolve()
      if (fails) {
        await expect(full).toHaveCount(0)
        await expect(thumb).toBeVisible()
        await expect(dialog.locator('[data-slot="avatar-fallback"]')).toHaveCount(0)
      } else {
        await expect(full).toHaveCSS("opacity", "1")
      }
      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
    }
    expect(new Set(variants)).toEqual(new Set(["?size=small", ""]))
  } finally {
    releaseProfile()
    smallGate.resolve()
    fullGate.resolve()
  }
})

test("a profile lists each current choir placement separately from singing abilities", async ({ page, users }) => {
  const singer = await users.create("Profile singer")
  await sql(`insert into voice_capability (user_id, voice) values ($1, 'B2')`, [singer.id])
  await signIn(page, alto)
  await page.goto(`/members/${singer.id}`)
  const sections = page.getByRole("region", { name: "Sings in" })
  await expect(sections).toHaveCount(0)
  await expect(
    page.getByRole("region", { name: "Sings", exact: true }).getByText("B2: can sing", { exact: true })
  ).toBeVisible()

  const suffix = crypto.randomUUID().slice(0, 8)
  const names = [`KK${suffix}`, `MK${suffix}`]
  for (const name of names) {
    const { rows } = await sql(`insert into "group" (name, type) values ($1, 'choir') returning id`, [name])
    const choirId = rows[0].id
    await sql(`insert into choir (group_id) values ($1)`, [choirId])
    const sectionId = await addSection(choirId, "B")
    await sql(
      `with placement as (
         insert into choir_placement (user_id, choir_id, start_date) values ($1, $2, '2020-01-01') returning id
       )
       insert into voice_period (placement_id, start_date, section_id, voice)
       select id, '2020-01-01', $3, 'B1' from placement`,
      [singer.id, choirId, sectionId]
    )
  }
  await sql(`insert into voice_capability (user_id, voice) values ($1, 'B1')`, [singer.id])
  await page.reload()
  await expect(sections.getByRole("listitem")).toHaveCount(2)
  const range = page.getByRole("region", { name: "Sings", exact: true })
  const b1 = range.getByRole("listitem").filter({ hasText: "B1: can sing" })
  const b2 = range.getByRole("listitem").filter({ hasText: "B2: can sing" })
  for (const name of names) {
    await expect(sections.getByRole("link", { name: `Show members in ${name}B1` })).toHaveAttribute(
      "href",
      `/members?section=${name}B1`
    )
    await expect(b1.getByText(name, { exact: true })).toBeVisible()
    await expect(b2.getByText(name, { exact: true })).toHaveCount(0)
  }
  await expect(sections.getByText("Sings in", { exact: true })).toHaveCount(0)
  await expect(page.getByRole("main").locator(":scope > :last-child")).toContainText("View history")
  await sections.getByRole("link", { name: `Show members in ${names[0]}B1` }).click()
  await expect(page).toHaveURL(new RegExp(`/members\\?section=${names[0]}B1$`))
  await expect(page.getByRole("link", { name: new RegExp(singer.name) })).toBeVisible()
})

test("a member edits their own voices and sees them on their profile", async ({ page }) => {
  await signIn(page, alto)
  await page.goto("/me")
  await expect(page.getByRole("heading", { level: 1, name: alto.name })).toBeVisible()
  await expect(page.getByText(alto.email)).toHaveCount(0)

  await page.getByRole("main").getByRole("link", { name: "Account settings" }).click()
  await expect(page).toHaveURL(/\/me\/settings$/)
  await expect(page.getByText(alto.email)).toBeVisible()
  const card = page.getByRole("region", { name: "Can sing", exact: true })
  await expect(card.getByRole("checkbox")).toHaveCount(0)
  await card.getByRole("button", { name: "Edit", exact: true }).click()
  const voice = card.getByRole("checkbox", { name: "A2", exact: true })
  await expect(voice).toBeVisible()
  const wanted = !(await voice.isChecked())
  await voice.click()
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PUT" && new URL(response.url()).pathname === `/api/v1/members/${alto.id}/profile`
  )
  await card.getByRole("button", { name: "Save", exact: true }).click()
  expect((await saved).status()).toBe(200)
  await expect(card.getByText(wanted ? "A2: can sing" : "A2: not reported", { exact: true })).toBeVisible()
  await expect(card.getByRole("button", { name: "Edit", exact: true })).toBeEnabled()
  await expect(card.getByText("Your profile has been saved.")).toHaveCount(0)

  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "My account" }).click()
  await expect(page).toHaveURL(/\/me$/)
  const range = page.getByRole("region", { name: "Sings", exact: true })
  await expect(range.getByText(wanted ? "A2: can sing" : "A2: not reported", { exact: true })).toBeVisible()
})

test("another member's profile has no edit control, the API refuses the edit, and unknown members are not found", async ({
  page
}) => {
  await signIn(page, admin)
  await page.goto(`/members/${alto.id}`)

  await expect(page.getByRole("heading", { level: 1, name: alto.name })).toBeVisible()
  await expect(page.getByRole("main").getByRole("link", { name: "Account settings" })).toHaveCount(0)
  await expect(page.getByText(alto.email)).toHaveCount(0)

  await page.goto(`/members/${alto.id}/history`)
  await page.getByRole("button", { name: "Edit history" }).click()
  await expect(page.getByRole("button", { name: "Record a period" })).toBeVisible()
  await page.getByRole("button", { name: "Done editing" }).click()
  await expect(page.getByRole("button", { name: "Edit history" })).toBeVisible()

  const status = await page.evaluate(
    async (memberId) =>
      (
        await fetch(`/api/v1/members/${memberId}/profile`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ voices: ["B1"] })
        })
      ).status,
    alto.id
  )
  expect(status).toBe(403)

  // An unknown member looks the same as one the caller may not see.
  await page.goto(`/members/${crypto.randomUUID()}`)

  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible()
  await expect(primaryNavigation(page)).toBeVisible()
})

test("the directory loads another batch when scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, alto)
  await page.route("**/api/v1/members?*", async (route) => {
    const url = new URL(route.request().url())
    const batch = Number(url.searchParams.get("page") || 1)
    const items = Array.from({ length: batch === 1 ? 24 : 1 }, (_, index) => ({
      id: `00000000-0000-4000-8000-${String((batch - 1) * 24 + index + 1).padStart(12, "0")}`,
      name: `Directory singer ${String((batch - 1) * 24 + index + 1).padStart(2, "0")}`,
      username: null,
      image: null,
      choirs: []
    }))
    await route.fulfill({ json: { query: "", sections: [], page: batch, totalPages: 2, total: 25, items } })
  })
  await page.goto("/members")
  const heading = page.getByRole("heading", { level: 1, name: "Members (25)" })
  await expect(heading).toBeVisible()
  await expect(page.getByText("25 members", { exact: true })).toHaveCount(0)
  await expect(page.getByText("Directory singer 01")).toBeVisible()
  const toggle = page.getByRole("button", { name: "Tiles" })
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 })
    const titleBounds = await heading.boundingBox()
    const toggleBounds = await toggle.boundingBox()
    const searchBounds = await page.getByLabel("Find a member").boundingBox()
    if (!titleBounds || !toggleBounds || !searchBounds) throw new Error("Missing directory header")
    expect(toggleBounds.x).toBeGreaterThan(titleBounds.x + titleBounds.width)
    expect(toggleBounds.y).toBeLessThan(searchBounds.y)
    if (width > 1000) expect(searchBounds.width).toBeLessThanOrEqual(768)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByText("Directory singer 24").scrollIntoViewIfNeeded()
  await expect(page.getByText("Directory singer 25")).toBeVisible()
  await expect(heading).toBeVisible()
})

test("a member filters by section, keeps the search, and returns with browser history", async ({ page, users }) => {
  const singer = await users.create("Section singer")
  const another = await users.create("Section another")
  const name = `DK${crypto.randomUUID().slice(0, 8)}`
  const { rows } = await sql(`insert into "group" (name, type) values ($1, 'choir') returning id`, [name])
  const choirId = rows[0].id
  await sql(`insert into choir (group_id) values ($1)`, [choirId])
  const sectionId = await addSection(choirId, "S")
  await sql(
    `with placement as (
       insert into choir_placement (user_id, choir_id, start_date) values ($1, $2, '2020-01-01') returning id
     )
     insert into voice_period (placement_id, start_date, section_id, voice)
     select id, '2020-01-01', $3, 'S1' from placement`,
    [singer.id, choirId, sectionId]
  )
  await signIn(page, alto)
  await page.goto("/members")
  await page.getByLabel("Find a member").fill("Section")
  await expect(page).toHaveURL(/query=Section/)
  await page.getByRole("combobox", { name: "Filter by section" }).click()
  await page.getByRole("option", { name: `${name}S1`, exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`query=Section&section=${name}S1`))
  await expect(page.locator(`a[href="/members/${singer.id}"]`)).toBeVisible()
  await expect(page.locator(`a[href="/members/${another.id}"]`)).toHaveCount(0)
  await expect(page.getByRole("heading", { name: "Members (1)" })).toBeVisible()
  await page.reload()
  await expect(page.getByRole("heading", { name: "Members (1)" })).toBeVisible()
  await page.goBack()
  await expect(page.getByLabel("Find a member")).toHaveValue("Section")
  await expect(page).toHaveURL(/query=Section$/)
  await page.goForward()
  await expect(page.getByRole("heading", { name: "Members (1)" })).toBeVisible()
})

test("a member crops and removes their profile picture on a phone-sized screen", async ({ page, browser }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, alto)
  await page.goto("/me/edit")
  await expect(page).toHaveURL(/\/me\/settings$/)
  const file = page.getByLabel("Choose picture")
  await file.setInputFiles({ name: "broken.png", mimeType: "image/png", buffer: Buffer.from("invalid") })
  await expect(page.getByText(/Could not change your picture/)).toBeVisible()
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = 600
    canvas.height = 400
    const ctx = canvas.getContext("2d")
    if (ctx) ctx.fillRect(0, 0, 300, 400)
    return canvas.toDataURL().split(",")[1]
  })
  await file.setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") })
  const preview = page.getByRole("dialog", { name: "Profile picture" }).locator("canvas")
  await expect(preview).toBeVisible()
  const grid = preview.locator("+ svg")
  const bounds = await preview.boundingBox()
  if (!bounds) throw new Error("Missing preview")
  const before = await preview.evaluate((el: HTMLCanvasElement) => el.toDataURL())
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width * 0.7, bounds.y + bounds.height / 2, { steps: 5 })
  await expect(grid).toHaveCSS("opacity", "1")
  await page.mouse.up()
  await expect(grid).toHaveCSS("opacity", "0")
  expect(await preview.evaluate((el: HTMLCanvasElement) => el.toDataURL())).not.toBe(before)
  // Playwright's touchscreen exposes only tap. Chromium can send both contacts together.
  const touch = await page.context().newCDPSession(page)
  const fingers = (distance: number) =>
    [-1, 1].map((direction, id) => ({
      id,
      x: bounds.x + bounds.width / 2 + direction * distance,
      y: bounds.y + bounds.height / 2
    }))
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(24) })
  await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(72) })
  await expect(grid).toHaveCSS("opacity", "1")
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  await touch.detach()
  await expect(grid).toHaveCSS("opacity", "0")
  await expect(page.getByRole("slider", { name: "Zoom" })).toHaveValue("3")
  await page.getByText("Adjust with sliders").click()
  await expect(page.getByRole("slider", { name: "Horizontal position" })).toBeVisible()
  await page.getByRole("slider", { name: "Zoom" }).fill("2")
  await page.getByRole("button", { name: "Save picture" }).click()
  await expect(page.locator('main img[src*="/avatar/"]')).toBeVisible()
  await page.goto("/me")
  const other = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await signIn(other, tenor)
  await other.goto(`/members/${alto.id}`)
  for (const viewer of [page, other]) {
    await viewer.getByRole("button", { name: "View profile picture" }).click()
    const dialog = viewer.getByRole("dialog", { name: alto.name })
    const full = dialog.locator("img[data-avatar-full]")
    await expect(full).toHaveCSS("opacity", "1")
    expect((await full.boundingBox())?.width).toBeGreaterThan(300)
    if (viewer === page) await viewer.keyboard.press("Escape")
    else await viewer.mouse.click(10, 10)
    await expect(dialog).toBeHidden()
  }
  await other.close()
  await page.goto("/me/settings")
  await page.getByRole("button", { name: "Remove picture" }).click()
  await expect(page.locator('main img[src*="/avatar/"]')).toHaveCount(0)
})
