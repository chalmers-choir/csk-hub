import { expect, test } from "@playwright/test"
import { fixtures, signIn } from "./support"

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: "reduce" })

const lists = [
  {
    name: "News",
    address: "/news?query=refresh-journey",
    matches: (url: URL) => url.pathname === "/api/v1/posts" && url.searchParams.get("query") === "refresh-journey"
  },
  {
    name: "Events",
    address: "/events?type=Meeting&when=recent",
    matches: (url: URL) =>
      url.pathname === "/api/v1/events" &&
      url.searchParams.get("type") === "Meeting" &&
      url.searchParams.get("when") === "recent"
  }
]

for (const { name, address, matches } of lists) {
  test(`pull to refresh ${name} keeps the controls still and refreshes only on release`, async ({ page }) => {
    await signIn(page, fixtures.alto)
    await page.route("**/api/realtime/events", (route) => route.abort())

    let reads = 0
    let hold = false
    const release = Promise.withResolvers<void>()
    await page.route(matches, async (route) => {
      reads++
      if (hold) await release.promise
      const response = await route.fetch()
      // A short list with no next page also needs to be refreshable.
      await route.fulfill({
        response,
        json: { ...(await response.json()), items: [], pinnedItems: [], pendingAttendance: [], nextCursor: null }
      })
    })

    await page.goto(address)
    const heading = page.getByRole("heading", { level: 1, name, exact: true })
    const list = page.locator("[data-pull-to-refresh]")
    const content = list.locator("[data-pull-content]")
    await expect(heading).toBeVisible()
    await expect(list).toHaveAttribute("data-pull-to-refresh", "idle")
    const before = await list.boundingBox()
    const header = await heading.boundingBox()
    const original = await content.boundingBox()
    if (!before || !header || !original) throw new Error("Missing list or header")
    const initialReads = reads

    const touch = await page.context().newCDPSession(page)
    const x = before.x + before.width / 2
    const y = before.y + 20
    const start = () => touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
    const move = (dy: number, dx = 0) =>
      touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + dx, y: y + dy }] })
    const end = () => touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })

    try {
      // Pulling the toolbar neither moves it nor arms refresh; the native rubber-band gesture is prevented.
      await expect(page.locator("[data-list-toolbar]")).toHaveCSS("position", "sticky")
      await page.evaluate(() => {
        window.addEventListener(
          "touchmove",
          (event) => {
            document.body.dataset.headerPullPrevented = String(event.defaultPrevented)
          },
          { passive: true, once: true }
        )
      })
      const hx = header.x + header.width / 2
      const hy = header.y + header.height / 2
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: hx, y: hy }] })
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: hx, y: hy + 120 }] })
      await end()
      await expect(page.locator("body")).toHaveAttribute("data-header-pull-prevented", "true")
      await expect(list).toHaveAttribute("data-pull-to-refresh", "idle")
      expect((await heading.boundingBox())?.y).toBeCloseTo(header.y, 0)
      expect(reads).toBe(initialReads)

      await start()
      await move(40)
      await expect(list).toHaveAttribute("data-pull-to-refresh", "pulling")
      await end()
      await expect(list).toHaveAttribute("data-pull-to-refresh", "idle")
      expect(reads).toBe(initialReads)

      await start()
      await move(10, 100)
      await end()
      await expect(list).toHaveAttribute("data-pull-to-refresh", "idle")
      expect(reads).toBe(initialReads)

      hold = true
      await start()
      await move(24)
      await move(160)
      await expect(list).toHaveAttribute("data-pull-to-refresh", "armed")
      expect(reads).toBe(initialReads)
      expect((await heading.boundingBox())?.y).toBeCloseTo(header.y, 0)
      expect((await content.boundingBox())?.y).toBeGreaterThan(original.y + 60)
      const armedY = (await content.boundingBox())?.y ?? 0
      await move(310)
      await expect(list).toHaveAttribute("data-pull-to-refresh", "armed")
      expect((await content.boundingBox())?.y).toBeGreaterThan(armedY + 15)
      expect((await heading.boundingBox())?.y).toBeCloseTo(header.y, 0)
      expect(reads).toBe(initialReads)

      await end()
      await expect(list).toHaveAttribute("data-pull-to-refresh", "refreshing")
      await expect(list.getByText("Refreshing…")).toBeAttached()
      await expect(list.locator("[data-slot=spinner]")).toBeVisible()
      await expect.poll(() => reads).toBe(initialReads + 1)

      // A second gesture during the same fetch must not start another.
      await start()
      await move(160)
      await end()
      expect(reads).toBe(initialReads + 1)
      await expect(list).toHaveAttribute("data-pull-to-refresh", "refreshing")
    } finally {
      release.resolve()
      await touch.detach()
    }
    await expect(list).toHaveAttribute("data-pull-to-refresh", "idle")
    await expect.poll(async () => (await content.boundingBox())?.y).toBeCloseTo(original.y, 0)
    await expect(page).toHaveURL(address)
  })
}

test("messages and members bounce without moving their toolbar or refreshing", async ({ page }) => {
  await signIn(page, fixtures.alto)
  const touch = await page.context().newCDPSession(page)
  try {
    for (const address of ["/messages", "/members"]) {
      await page.goto(address)
      const toolbar = page.locator("[data-list-toolbar]")
      const content = page.locator("[data-elastic-list]")
      await expect(content).toBeVisible()
      const header = await toolbar.boundingBox()
      const rows = await content.boundingBox()
      if (!header || !rows) throw new Error("Missing list or toolbar")
      const x = rows.x + rows.width / 2
      const y = rows.y + 10
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] })
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + 100 }] })
      await expect(content).toHaveAttribute("data-elastic-list", "pulling")
      expect((await toolbar.boundingBox())?.y).toBeCloseTo(header.y, 0)
      expect((await content.boundingBox())?.y).toBeGreaterThan(rows.y + 30)
      await expect(page.locator("[data-pull-to-refresh]")).toHaveCount(0)
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
      await expect(content).toHaveAttribute("data-elastic-list", "idle")
      await expect.poll(async () => (await content.boundingBox())?.y).toBeCloseTo(rows.y, 0)
    }
  } finally {
    await touch.detach()
  }
})
