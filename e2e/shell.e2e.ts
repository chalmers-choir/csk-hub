import { expect, type Page, test } from "@playwright/test"
import { chooseLocale, fixtures, primaryNavigation, signIn, skeletons, submitLogin } from "./support"

const { alto, admin } = fixtures

test("a signed-out member opening a protected page signs in and returns to it", { tag: "@smoke" }, async ({ page }) => {
  await chooseLocale(page, "en")
  await page.goto("/members?q=tenor")

  await expect(page).toHaveURL(/\/login\?returnTo=%2Fmembers%3Fq%3Dtenor$/)
  await submitLogin(page, alto.email)

  await expect(page).toHaveURL(/\/members\?q=tenor$/)
  await expect(primaryNavigation(page)).toBeVisible()
})

test(
  "a wrong password keeps the member on the login screen with an explanation",
  { tag: "@smoke" },
  async ({ page }) => {
    await chooseLocale(page, "en")
    await page.goto("/login")

    const response = await submitLogin(page, alto.email, "not-the-password")

    expect(response.status()).toBe(401)
    await expect(page.getByText("Unable to sign in. Check your email or username and password")).toBeVisible()
    await expect(page).toHaveURL(/\/login$/)
  }
)

test("a signed-in member opening the login page goes to their start page", async ({ page }) => {
  await signIn(page, alto)

  await page.goto("/login")

  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole("heading", { level: 1, name: `Hi ${alto.name.split(" ")[0]}` })).toBeVisible()
})

test(
  "an ordinary member has no administration link and is refused administration in the app",
  { tag: "@smoke" },
  async ({ page }) => {
    await signIn(page, alto)

    await expect(primaryNavigation(page).getByRole("link", { name: "News" })).toBeVisible()
    await expect(primaryNavigation(page).getByRole("link", { name: "Admin" })).toHaveCount(0)
    // The SPA serves every web path; the shell stays and the page shows the denial.
    await page.goto("/admin/users")
    await expect(page.getByRole("heading", { level: 1, name: "No access" })).toBeVisible()
    await expect(primaryNavigation(page)).toBeVisible()
  }
)

test("an Admin sees the administration link", { tag: "@smoke" }, async ({ page }) => {
  await signIn(page, admin)

  await expect(primaryNavigation(page).getByRole("link", { name: "Admin" })).toBeVisible()
})

// Safari's error names no file. TanStack Router reloads once per error message in a session, so after
// one deployment's reload it no longer reloads for this message.
const safariImportFailure = "Importing a module script failed."

/** Opens Admin on a phone as if an earlier deployment in this session had already been recovered. */
async function openAdminAfterEarlierRecovery(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, admin)
  await page.goto("/admin")
  await expect(page.getByRole("heading", { name: "Admin", exact: true })).toBeVisible()
  await page.evaluate(
    (message) => sessionStorage.setItem(`tanstack_router_reload:${message}`, "1"),
    safariImportFailure
  )

  // Stand in for the Members page's outdated chunk, which the router loads with import(), including
  // the event Vite emits in production. A production build names it after the route file; the
  // `users-` icon chunk shares the prefix but the Admin page has already loaded it.
  await page.route(
    ({ pathname, searchParams }) =>
      (pathname === "/src/app/routes/_app/admin/users.tsx" && searchParams.has("tsr-split")) ||
      /^\/assets\/users-[^/]+\.js$/.test(pathname),
    (route) =>
      route.fulfill({
        contentType: "text/javascript",
        body: `
          const error = new TypeError(${JSON.stringify(safariImportFailure)});
          window.dispatchEvent(Object.assign(new Event("vite:preloadError"), { payload: error }));
          throw error;
        `
      }),
    { times: 1 }
  )
}

function membersNavigations(page: Page) {
  const navigations: string[] = []
  page.on("request", (request) => {
    if (request.isNavigationRequest() && new URL(request.url()).pathname === "/admin/users")
      navigations.push(request.url())
  })
  return navigations
}

test("on Safari, a page whose code a later deployment removed reloads at the requested URL", async ({ page }) => {
  await openAdminAfterEarlierRecovery(page)
  await page.route(
    (url) => url.pathname === "/",
    (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<script type="module" src="/assets/updated-entry.js"></script>'
      }),
    { times: 1 }
  )

  const reload = page.waitForRequest(
    (request) => request.isNavigationRequest() && new URL(request.url()).pathname === "/admin/users"
  )
  await page.locator('main a[href="/admin/users"]').click()
  await reload
  await expect(page).toHaveURL(/\/admin\/users$/)
  await expect(page.getByRole("heading", { level: 1, name: "Members" })).toBeVisible()
})

test("a page whose code fails to load while the build is unchanged shows the error without reloading", async ({
  page
}) => {
  await openAdminAfterEarlierRecovery(page)
  const navigations = membersNavigations(page)

  await page.locator('main a[href="/admin/users"]').click()

  await expect(page.getByRole("heading", { level: 1, name: "Something went wrong" })).toBeVisible()
  expect(navigations).toEqual([])
})

test("on desktop, the avatar remains accessible while the navbar expands at the top", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 420 })
  await signIn(page, admin)
  await page.goto("/members")
  const header = page.locator("header[data-navigation]")
  const avatar = header.getByRole("button", { name: "My account", exact: true })
  await expect(avatar).toBeVisible()
  await expect(page.locator("html")).toHaveCSS("overscroll-behavior-y", "none")
  await expect(page.locator("html")).not.toHaveCSS("overflow-y", "hidden")
  await page.mouse.move(40, 350)
  await page.evaluate(() => window.scrollTo(0, 500))
  await expect(header).toHaveAttribute("data-collapsed", "")

  // Sample the control through the collapse/expand animation, not only after it settles.
  const reachable = await avatar.evaluate(async (button) => {
    window.scrollTo(0, 0)
    const end = performance.now() + 400
    do {
      const box = button.getBoundingClientRect()
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      if (!hit || !button.contains(hit)) return false
      await new Promise(requestAnimationFrame)
    } while (performance.now() < end)
    return true
  })
  expect(reachable).toBe(true)
  await expect(header).not.toHaveAttribute("data-collapsed", "")
  await avatar.click()
  await expect(page.getByRole("dialog", { name: "My account" })).toBeVisible()
})

test("on a phone, the menu and the quick-access bar navigate", { tag: "@smoke" }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, alto)

  const menu = page.getByRole("button", { name: "Open menu" })
  await menu.click()
  await expect(primaryNavigation(page)).toBeVisible()
  await expect(page.getByRole("button", { name: "Close menu" })).toHaveCount(0)
  await page.mouse.click(10, 400)
  await expect(menu).toBeVisible()
  await menu.click()
  await primaryNavigation(page).getByRole("link", { name: "Members" }).click()
  await expect(page).toHaveURL(/\/members$/)
  await expect(page.getByRole("main")).toHaveCSS("padding-left", "16px")
  await expect(page.getByRole("main")).toHaveCSS("padding-right", "16px")

  await page.getByRole("link", { name: "Events" }).last().click()
  await expect(page).toHaveURL(/\/events$/)
  await expect(page.getByRole("main")).toHaveCSS("padding-left", "16px")
  await expect(page.getByRole("main")).toHaveCSS("padding-right", "16px")
  await expect(page.locator("header[data-navigation] > div").first()).toHaveCSS("padding-left", "16px")
  await expect(page.locator("header[data-navigation] > div").first()).toHaveCSS("padding-right", "16px")

  await page.goto("/news")
  await expect(page.getByRole("heading", { level: 1, name: "News" })).toBeVisible()
  await expect(page.getByRole("main")).toHaveCSS("padding-left", "16px")
  await expect(page.getByRole("main")).toHaveCSS("padding-right", "16px")

  await page.goto("/messages")
  const inbox = page.getByRole("region", { name: "Messages" })
  await expect(inbox).toBeVisible()
  await expect(inbox.locator("[data-list-toolbar]")).toHaveCSS("position", "static")
  await expect(inbox).toHaveCSS("padding-left", "16px")
  await expect(inbox).toHaveCSS("padding-right", "16px")
})

test("on a phone, short pages contain overscroll without moving the shell", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, alto)
  await page.goto("/no-such-page")
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible()
  const pane = page.locator('[data-scroll-restoration-id="page"]')
  const menu = page.getByRole("button", { name: "Open menu" })
  const bar = page.getByRole("navigation", { name: "Quick access" })
  // Sticky elements inside a scrolling pane can move with iOS rubber-banding, even when the document is locked.
  expect(await pane.locator("[data-navigation]").count()).toBe(0)
  await expect(page.locator("[data-navigation]")).toHaveCSS("position", "relative")
  // Safari skips a scroll container with no scrollable overflow when routing touch gestures.
  await expect.poll(() => pane.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(1)
  await expect(pane).toHaveCSS("overscroll-behavior-y", "contain")
  await expect(page.locator("html")).toHaveCSS("overflow-y", "hidden")
  await expect(page.locator("html")).toHaveCSS("overscroll-behavior-y", "none")
  const initialBarY = (await bar.boundingBox())?.y
  const initialHeaderY = (await menu.boundingBox())?.y
  await page.mouse.move(195, 250)
  await page.mouse.wheel(0, 500)
  await expect.poll(() => pane.evaluate((element) => element.scrollTop)).toBe(1)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  expect((await bar.boundingBox())?.y).toBe(initialBarY)
  expect((await menu.boundingBox())?.y).toBe(initialHeaderY)
  await page.mouse.wheel(0, -500)
  await expect.poll(() => pane.evaluate((element) => element.scrollTop)).toBe(0)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)

  // The same boundary containment applies when a page genuinely has content to scroll.
  await page.setViewportSize({ width: 390, height: 500 })
  await page.goto("/members")
  const membersTitle = page.getByRole("heading", { level: 1, name: "Members" })
  await expect(membersTitle).toBeVisible()
  const toolbar = page.locator("[data-list-toolbar]")
  await expect(toolbar).toHaveCSS("position", "static")
  await expect(pane).toHaveCSS("overscroll-behavior-y", "contain")
  const toolbarTop = (await toolbar.boundingBox())?.y
  await expect.poll(() => pane.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeGreaterThan(100)
  await page.mouse.move(195, 350)
  await page.mouse.wheel(0, 10000)
  await expect.poll(() => pane.evaluate((element) => element.scrollTop)).toBeGreaterThan(100)
  expect((await toolbar.boundingBox())?.y).toBeLessThan((toolbarTop ?? 0) - 100)
  await expect(page.getByLabel("Find a member")).not.toBeInViewport()
  await page.mouse.wheel(0, 10000)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await expect(menu).toBeInViewport({ ratio: 1 })
  await expect(bar).toBeInViewport({ ratio: 1 })
  await page.mouse.wheel(0, -10000)
  await expect.poll(() => pane.evaluate((element) => element.scrollTop)).toBe(0)
  await page.mouse.wheel(0, -10000)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)

  // Signed-in information pages share the shell; public visitors keep native window scrolling.
  await page.goto("/privacy")
  await expect(page.locator("html")).toHaveCSS("overflow-y", "hidden")
  await page.context().clearCookies()
  await page.goto("/privacy")
  await expect(page.locator("html")).not.toHaveCSS("overflow-y", "hidden")
  await expect(page.locator("html")).toHaveCSS("overscroll-behavior-y", "auto")
})

test("on a phone, the header and the quick-access bar stay in place while the page scrolls", async ({ page }) => {
  const height = 500
  await page.setViewportSize({ width: 390, height })
  await signIn(page, alto)
  await page.goto("/members")
  const pane = page.locator('[data-scroll-restoration-id="page"]')
  const bar = page.getByRole("navigation", { name: "Quick access" })
  const scrollTop = () => pane.evaluate((element) => element.scrollTop)
  const position = 2 * height
  await expect.poll(() => pane.evaluate((element) => element.scrollHeight)).toBeGreaterThan(position + height)

  const wash = bar.locator("[data-pointer-wash]")
  const barBounds = await bar.boundingBox()
  if (!barBounds) throw new Error("Missing quick-access bar")
  const background = await wash.evaluate((element) => getComputedStyle(element).backgroundImage)
  await page.mouse.move(barBounds.x + 20, barBounds.y + barBounds.height / 2)
  const first = await wash.evaluate((element) => getComputedStyle(element).transform)
  await page.mouse.move(barBounds.x + barBounds.width - 20, barBounds.y + barBounds.height / 2)
  await expect.poll(() => wash.evaluate((element) => getComputedStyle(element).transform)).not.toBe(first)
  await expect(wash).toHaveCSS("background-image", background)

  await page.mouse.move(195, 250)
  await page.mouse.wheel(0, position)

  await expect.poll(scrollTop).toBe(position)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await expect(page.getByRole("button", { name: "Open menu" })).toBeInViewport({ ratio: 1 })
  await expect(bar.getByRole("button", { name: "Show quick access" })).toBeInViewport({ ratio: 1 })

  // Another page starts at its top, and going back returns to where the member was.
  // The bar is outside the pane, so Playwright can't scroll the pane to reach the link.
  await bar.getByRole("button", { name: "Show quick access" }).click()
  await bar.getByRole("link", { name: "Events" }).click()
  await expect(page).toHaveURL(/\/events$/)
  await expect.poll(scrollTop).toBe(0)
  await page.goBack()
  await expect.poll(scrollTop).toBe(position)

  // Members is reached through the mobile menu. Selecting it again does not make a new history entry.
  const entryKey = await page.evaluate(() => history.state.__TSR_key)
  await page.getByRole("button", { name: "Open menu" }).click()
  await primaryNavigation(page).getByRole("link", { name: "Members" }).click()
  await expect.poll(scrollTop).toBe(0)
  await expect(page).toHaveURL("/members")
  expect(await page.evaluate(() => history.state.__TSR_key)).toBe(entryKey)
})

for (const [screen, width] of [
  ["a phone", 390],
  ["a computer", 1200]
] as const)
  test(`on ${screen}, leaving a page that is still loading keeps the place on the page before`, async ({ page }) => {
    await page.setViewportSize({ width, height: 500 })
    await signIn(page, alto)
    await page.goto("/members")
    const scrollTop = () =>
      page.evaluate(
        () => window.scrollY || document.querySelector('[data-scroll-restoration-id="page"]')?.scrollTop || 0
      )
    const position = 600
    const singer = page.getByRole("main").getByRole("listitem").first()
    await expect(singer).toBeVisible()

    // The member's page never gets its data, so it stays on its loading placeholder.
    await page.route("**/api/v1/members/*", () => {})
    await page.mouse.move(195, 250)
    await page.mouse.wheel(0, position)
    await expect.poll(scrollTop).toBe(position)
    // The directory column can be narrower on desktop. Click a visible member, not a fixed x coordinate.
    const point = await page.locator('main a[href^="/members/"]').evaluateAll((links) => {
      for (const link of links) {
        const rect = link.getBoundingClientRect()
        const top = Math.max(100, rect.top)
        const bottom = Math.min(window.innerHeight - 70, rect.bottom)
        if (bottom - top > 10 && rect.width > 10) {
          const x = rect.left + rect.width / 2
          const y = (top + bottom) / 2
          // A sticky toolbar may cover a link whose rectangle is technically inside the viewport.
          if (link.contains(document.elementFromPoint(x, y))) return { x, y }
        }
      }
      return null
    })
    if (!point) throw new Error("No member link in the viewport")
    await page.mouse.click(point.x, point.y)
    await expect(page).toHaveURL(/\/members\/.+$/)
    await expect(skeletons(page).first()).toBeVisible()
    await expect.poll(scrollTop).toBeLessThan(position)

    await page.goBack()
    await expect(singer).toBeAttached()
    await expect.poll(scrollTop).toBe(position)
    if (width >= 768) {
      const entryKey = await page.evaluate(() => history.state.__TSR_key)
      await primaryNavigation(page).getByRole("link", { name: "Members", exact: true }).click()
      await expect.poll(scrollTop).toBe(0)
      await expect(page).toHaveURL("/members")
      expect(await page.evaluate(() => history.state.__TSR_key)).toBe(entryKey)
    }
  })

test("an unknown path shows Page not found inside the app", async ({ page }) => {
  await signIn(page, alto)

  await page.goto("/no-such-page")

  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible()
  await expect(primaryNavigation(page)).toBeVisible()
})

test("a locale bundle failure offers to reload the app", async ({ page }) => {
  await chooseLocale(page, "de")
  const localeBundle = (url: URL) => /\/(messages\/de\.json|assets\/de-[\w-]+\.js)$/.test(url.pathname)
  await page.route(localeBundle, (route) => route.abort())

  await page.goto("/login")
  await expect(page.getByRole("heading", { name: "CSK Hub konnte nicht geladen werden" })).toBeVisible()

  await page.unroute(localeBundle)
  await page.getByRole("button", { name: "Seite neu laden" }).click()
  await expect(page.getByRole("heading", { name: "Anmelden" })).toBeVisible()
})

test("an initial session failure can be retried", async ({ page }) => {
  await signIn(page, alto)
  await chooseLocale(page, "de")
  const sessionRead = (url: URL) => url.pathname === "/api/auth/get-session"
  await page.route(sessionRead, (route) => route.fulfill({ status: 500, json: { code: "INTERNAL" } }))

  await page.goto("/members")
  await expect(page.getByRole("heading", { name: "Etwas ist schiefgelaufen" })).toBeVisible()

  await page.unroute(sessionRead)
  await page.getByRole("button", { name: "Erneut versuchen" }).click()
  await expect(page.getByRole("heading", { name: /^Mitglieder \(\d+\)$/ })).toBeVisible()
})

test("signing out returns to the login screen and protects the app again", { tag: "@smoke" }, async ({ page }) => {
  await signIn(page, alto)

  await page.getByRole("button", { name: "My account" }).click()
  await page.getByRole("button", { name: "Logout" }).click()

  await expect(page).toHaveURL(/\/login$/)
  await page.goto("/")
  await expect(page).toHaveURL(/\/login\?returnTo=%2F$/)
})

test("install metadata, manifest, icons and service worker are served", async ({ page }) => {
  const manifest = await page.request.get("/manifest.webmanifest")
  expect(manifest.ok()).toBe(true)
  expect((await manifest.json()).name).toBe("CSK Hub")
  expect((await page.request.get("/web-app-manifest-192x192.png")).ok()).toBe(true)

  await signIn(page, alto)
  await expect(page.locator('meta[name="mobile-web-app-capable"]')).toHaveAttribute("content", "yes")
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute("content", "yes")
  await expect
    .poll(() => page.evaluate(async () => Boolean(await navigator.serviceWorker.getRegistration("/"))))
    .toBe(true)
})

test("on a phone, editing a Post hides quick access and keeps the caret above the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, admin)
  await page.goto("/news/new?publisher=personal")
  const bar = page.getByRole("navigation", { name: "Quick access" })
  const editor = page.getByRole("textbox", { name: "Post" })
  await expect(bar).toBeVisible()
  await page.getByLabel("Title").fill("Keyboard journey")
  await expect(bar).toBeHidden()
  await editor.click()
  await page.keyboard.type("The caret must remain visible.")
  // An overlay keyboard reduces only the visual viewport (older iOS), not the page pane.
  await page.evaluate(() => {
    const viewport = window.visualViewport
    if (!viewport) throw new Error("Expected visual viewport")
    Object.defineProperty(viewport, "height", { configurable: true, value: 440 })
    viewport.dispatchEvent(new Event("resize"))
  })
  await expect
    .poll(() =>
      editor.evaluate((element) => {
        const selection = window.getSelection()
        if (!selection?.focusNode || !element.contains(selection.focusNode)) return false
        const caret = document.createRange()
        caret.setStart(selection.focusNode, selection.focusOffset)
        caret.collapse(true)
        const bounds = caret.getBoundingClientRect()
        return bounds.top >= 50 && bounds.bottom <= 440
      })
    )
    .toBe(true)
  await expect(bar).toBeHidden()
  await page.evaluate(() => {
    const viewport = window.visualViewport
    if (!viewport) throw new Error("Expected visual viewport")
    Object.defineProperty(viewport, "height", { configurable: true, value: 844 })
    viewport.dispatchEvent(new Event("resize"))
  })
  await expect(bar).toBeVisible()
  await expect(editor).toBeFocused()

  // When the browser supports resizes-content, both the layout and visual viewport shrink.
  await page.evaluate(() => {
    if (window.visualViewport) Reflect.deleteProperty(window.visualViewport, "height")
  })
  await page.setViewportSize({ width: 390, height: 440 })
  await expect(bar).toBeHidden()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(bar).toBeVisible()
  await expect(editor).toBeFocused()
})
