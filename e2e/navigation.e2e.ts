import { expect, type Page, type Request } from "@playwright/test"
import firstRelease from "../releases/v0.6.0.json"
import { chooseLocale, fixtures, holdBack, mark, marker, primaryNavigation, signIn, skeletons, sql } from "./support"
import { test } from "./user-fixtures"

const { admin, alto, tenor } = fixtures

/** Long enough that a page waiting for the response would still show its loading state. */
const SLOW_API_MS = 5_000

/** Holds back every API response whose path is `path`; counts the requests. */
async function slowDown(page: Page, path: string, matches: (url: URL) => boolean = () => true) {
  const requests = { count: 0 }
  await page.route(
    (url) => url.pathname === path && matches(url),
    async (route) => {
      requests.count++
      await new Promise((resolve) => setTimeout(resolve, SLOW_API_MS))
      await route.continue().catch(() => {})
    }
  )
  return requests
}

/** Follows the page's reads of `paths`, so a journey can wait until all of them have been answered. */
function followReads(page: Page, paths: string[]) {
  const unanswered = new Set<Request>()
  page.on("request", (request) => {
    if (paths.includes(new URL(request.url()).pathname)) unanswered.add(request)
  })
  page.on("requestfinished", (request) => unanswered.delete(request))
  page.on("requestfailed", (request) => unanswered.delete(request))
  return { answered: () => expect.poll(() => unanswered.size).toBe(0) }
}

const greeting = (page: Page) => page.getByRole("heading", { level: 1, name: `Hi ${alto.name.split(" ")[0]}` })
const startPage = (page: Page) => page.getByRole("link", { name: "CSK Hub", exact: true })
const directory = (page: Page) => page.getByRole("heading", { level: 1, name: "Members" })
// The directory narrowed to tenor: other workers' sets and earlier stack runs hold more members than
// its first page shows. By address: they hold members of the same name too.
const tenorsDirectory = `/members?query=${tenor.username}`
const profileLink = (page: Page) => page.locator(`a[href="/members/${tenor.id}"]`)
const profile = (page: Page) => page.getByRole("heading", { level: 1, name: tenor.name })

/** After this long, opening a list again reads it again. */
const UNTIL_STALE_MS = 31_000

test("the directory searches the members it already has while the search is slow", async ({ page }) => {
  await signIn(page, alto)
  await page.goto(tenorsDirectory)
  await expect(profileLink(page)).toBeVisible()
  await page.getByRole("button", { name: "Tiles" }).click()
  await slowDown(page, "/api/v1/members")
  const search = page.getByLabel("Find a member")
  const noMatches = page.getByText("No members match your search.")
  await search.fill(tenor.username)
  await expect(page).toHaveURL(new RegExp(`query=${tenor.username}$`), { timeout: 2_000 })
  await expect(profileLink(page)).toBeVisible()
  await search.fill("nobody-by-this-name")
  await expect(page).toHaveURL(/query=nobody-by-this-name$/, { timeout: 2_000 })
  await expect(search).toBeFocused()
  await expect(profileLink(page)).toHaveCount(0, { timeout: 1_000 })
  // The API may still know someone, so the page doesn't say that there is nobody until it answers.
  await expect(page.getByText("Loading more members…")).toBeVisible({ timeout: 1_000 })
  await expect(noMatches).toHaveCount(0)
  await expect(skeletons(page)).toHaveCount(0)
  await expect(noMatches).toBeVisible({ timeout: 10_000 })
  await expect(page.getByRole("button", { name: "Tiles" })).toHaveAttribute("aria-pressed", "true")
})

test("opening a member right after typing is not undone by the search", async ({ page }) => {
  await signIn(page, alto)
  await page.goto(tenorsDirectory)
  await expect(profileLink(page)).toBeVisible()
  await slowDown(page, `/api/v1/members/${tenor.id}`)
  await page.getByLabel("Find a member").fill(tenor.username.slice(0, -1))
  // The search settles 100 ms after typing. The directory stays mounted for 150 ms after the click, so
  // this lets the search settle while the profile is opening.
  await page.waitForTimeout(50)
  await profileLink(page).click()

  await expect(profile(page)).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/members/${tenor.id}$`))
})

test("revisiting a page shows the cached page at once, and refreshes it only after a while", async ({ page }) => {
  await page.clock.install()
  await signIn(page, alto)
  await page.goto(tenorsDirectory)
  await expect(profileLink(page)).toBeVisible()

  await profileLink(page).click()
  await expect(profile(page)).toBeVisible()
  // The background navigation warmer may independently preload the unfiltered directory.
  const refreshes = await slowDown(page, "/api/v1/members", (url) => url.searchParams.get("query") === tenor.username)
  await page.goBack()
  await expect(profileLink(page)).toBeVisible({ timeout: 1_000 })
  await page.goForward()
  await expect(profile(page)).toBeVisible()
  expect(refreshes.count).toBe(0)

  await page.clock.fastForward(UNTIL_STALE_MS)
  await page.goBack()

  await expect(directory(page)).toBeVisible({ timeout: 1_000 })
  await expect(profileLink(page)).toBeVisible({ timeout: 1_000 })
  await expect(skeletons(page)).toHaveCount(0)
  await expect.poll(() => refreshes.count).toBeGreaterThan(0)
})

async function recordPageMoves(page: Page, typed = true) {
  await page.addInitScript(
    ({ typed }) => {
      const moves: string[] = []
      const loadingArrivals: string[] = []
      document.addEventListener("animationstart", (event) => {
        if (event.animationName === "pending-page-arrive") loadingArrivals.push(event.animationName)
      })
      const start = document.startViewTransition.bind(document)
      document.startViewTransition = (options) => {
        if (typeof options === "object") moves.push(...(options?.types ?? ["untyped"]))
        else moves.push("untyped")
        return start(options)
      }
      // The browser's visual-transition flag must not be needed for Back/Forward.
      Object.defineProperty(PopStateEvent.prototype, "hasUAVisualTransition", { get: () => false, configurable: true })
      if (!typed) {
        const supports = CSS.supports.bind(CSS)
        CSS.supports = (...args: [string] | [string, string]) =>
          args[0] === "selector(:active-view-transition-type(a))" ? false : supports(...(args as [string, string]))
      }
      Object.assign(window, { moves, loadingArrivals })
    },
    { typed }
  )
  return {
    moves: () => page.evaluate(() => (window as Window & { moves?: string[] }).moves),
    loadingArrivals: () => page.evaluate(() => (window as Window & { loadingArrivals?: string[] }).loadingArrivals),
    forget: () =>
      page.evaluate(() => {
        const recorded = window as Window & { moves?: string[]; loadingArrivals?: string[] }
        recorded.moves?.splice(0)
        recorded.loadingArrivals?.splice(0)
      })
  }
}

test("only app navigations move pages; browser Back and Forward don't animate twice", async ({ page }) => {
  const { moves, loadingArrivals, forget } = await recordPageMoves(page)
  await signIn(page, alto)
  await page.goto(tenorsDirectory)
  // Warm both routes so a loading state does not stand in for the page.
  await profileLink(page).click()
  await expect(profile(page)).toBeVisible()
  await page.goBack()
  await expect(directory(page)).toBeVisible()
  await forget()

  await profileLink(page).click()
  await expect(profile(page)).toBeVisible()
  expect(await moves()).toEqual(["forward"])
  await expect(page.locator("main [data-reveal-motion]").first()).toHaveAttribute("data-reveal-motion", "enabled")
  await page.goBack()
  await expect(directory(page)).toBeVisible()
  await expect(page.locator("main [data-reveal-motion]").first()).toHaveAttribute("data-reveal-motion", "none")
  await page.goForward()
  await expect(profile(page)).toBeVisible()
  await expect(page.locator("main [data-reveal-motion]").first()).toHaveAttribute("data-reveal-motion", "none")
  expect(await moves()).toEqual(["forward"])
  // A subsequent app link should still animate, even after a browser traversal.
  await page.goBack()
  await expect(directory(page)).toBeVisible()
  await profileLink(page).click()
  await expect(profile(page)).toBeVisible()
  expect(await moves()).toEqual(["forward", "forward"])
  await primaryNavigation(page).getByRole("link", { name: "Events" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "Events" })).toBeVisible()
  expect(await moves()).toEqual(["forward", "forward"])

  // No list knows what a Post's editor shows, so it has a loading state. The Post is for its author only.
  const post = await sql(
    `insert into post (title, body, author_id, audience_all, status, published_at, first_published_at)
     values ('Slow editor', $1::jsonb, $2, false, 'Published', now(), now()) returning id`,
    [JSON.stringify({ type: "doc", content: [{ type: "paragraph" }] }), alto.id]
  )
  const postId = post.rows[0].id
  await page.goto(`/news/${postId}`)
  await slowDown(page, `/api/v1/posts/${postId}/edit`)
  await page.getByRole("main").getByRole("button", { name: "Post actions" }).click()
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click()
  await expect(skeletons(page).first()).toBeVisible()
  await expect.poll(async () => (await loadingArrivals())?.length).toBe(1)
  await expect(page.getByLabel("Title")).toBeVisible({ timeout: 2 * SLOW_API_MS })
  expect(await moves()).toEqual([])
  expect(await loadingArrivals()).toEqual(["pending-page-arrive"])
})

test("a cold member profile arrives once, then replaces its skeleton without revealing again", async ({
  page,
  users
}) => {
  const member = await users.create("Cold profile")
  const { moves, loadingArrivals, forget } = await recordPageMoves(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, alto)
  const hold = await holdBack(page, `/api/v1/members/${member.id}`)
  try {
    await page.goto(`/members?query=${member.username}`)
    await forget()
    await page.locator(`a[href="/members/${member.id}"]`).click()
    await expect(page.locator('main[aria-busy="true"]')).toBeVisible()
    await expect.poll(async () => ((await moves()) ?? []).length + ((await loadingArrivals()) ?? []).length).toBe(1)
  } finally {
    hold()
  }
  const heading = page.getByRole("heading", { level: 1, name: member.name })
  await expect(heading).toBeVisible()
  await expect(page.locator("main [data-reveal-motion]").first()).toHaveAttribute("data-reveal-motion", "none")
  expect(((await moves()) ?? []).length + ((await loadingArrivals()) ?? []).length).toBe(1)
})

test("own profile History keeps the Profile tab active and slides only on app navigation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const { moves, forget } = await recordPageMoves(page)
  await signIn(page, alto)
  await page.goto("/me")
  const history = page.getByRole("link", { name: /View history/ })
  const activeTab = page.locator('[data-quick-access] a[href="/me"]')
  await expect(activeTab).toHaveAttribute("aria-current", "page")
  await history.click()
  const back = page.getByRole("link", { name: "Back to profile" })
  await expect(back).toBeVisible()
  await expect(page).toHaveURL("/me/history")
  await expect(activeTab).toHaveAttribute("aria-current", "page")
  await page.goBack()
  await expect(history).toBeVisible()
  await expect(activeTab).toHaveAttribute("aria-current", "page")
  await forget()

  await history.click()
  await expect(back).toBeVisible()
  expect(await moves()).toEqual(["forward"])
  await back.click()
  await expect(page).toHaveURL("/me")
  await expect(history).toBeVisible()
  expect(await moves()).toEqual(["forward", "back"])
  await expect(activeTab).toHaveAttribute("aria-current", "page")

  await history.click()
  await expect(back).toBeVisible()
  await forget()
  await page.goBack()
  await expect(history).toBeVisible()
  expect(await moves()).toEqual([])
  await expect(activeTab).toHaveAttribute("aria-current", "page")

  // The Profile tab is also highlighted on History, but this still navigates to the overview.
  await history.click()
  await expect(back).toBeVisible()
  await activeTab.click()
  await expect(page).toHaveURL("/me")
  await expect(history).toBeVisible()
})

test("no untyped fallback moves a page on browsers without transition types", async ({ page }) => {
  const { moves } = await recordPageMoves(page, false)
  await signIn(page, alto)
  await page.goto(tenorsDirectory)
  await profileLink(page).click()
  await expect(profile(page)).toBeVisible()
  await page.goBack()
  await expect(directory(page)).toBeVisible()
  await page.goForward()
  await expect(profile(page)).toBeVisible()
  expect(await moves()).toEqual([])
})

test("a cancelled browser Back doesn't suppress the next app navigation", async ({ page, users }) => {
  const { moves, forget } = await recordPageMoves(page)
  await signIn(page, await users.create("Navigation Author"))
  await page.goto("/news")
  await page.getByRole("button", { name: "Write a post" }).click()
  await page.getByLabel("Title", { exact: true }).fill("Unsaved navigation test")
  await forget()

  await page.evaluate(() => history.back())
  const leaving = page.getByRole("alertdialog", { name: "Leave without saving?" })
  await expect(leaving).toBeVisible()
  await leaving.getByRole("button", { name: "Stay" }).click()
  await expect(leaving).toBeHidden()
  await expect(page).toHaveURL(/\/news\/new\?publisher=personal$/)
  expect(await moves()).toEqual([])

  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "News" }).click()
  await leaving.getByRole("button", { name: "Leave" }).click()
  await expect(page.getByRole("heading", { level: 1, name: "News" })).toBeVisible()
  expect(await moves()).toEqual(["back"])
})

test("a cached page switches to not found after its background refresh confirms it is gone", async ({ page }) => {
  await signIn(page, alto)
  await page.goto(tenorsDirectory)
  await profileLink(page).click()
  await expect(profile(page)).toBeVisible()
  await page.goBack()
  await expect(directory(page)).toBeVisible()
  await page.waitForTimeout(1_500)

  let answer: () => void = () => {}
  const refresh = new Promise<void>((resolve) => {
    answer = resolve
  })
  try {
    await page.route(
      (url) => url.pathname === `/api/v1/members/${tenor.id}`,
      async (route) => {
        await refresh
        await route.fulfill({ status: 404, json: { code: "NOT_FOUND" } })
      }
    )
    await profileLink(page).click()
    await expect(profile(page)).toBeVisible()
  } finally {
    answer()
  }
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible()
  await expect(profile(page)).toHaveCount(0)
})

test("a failed page read can be retried without reloading the app", async ({ page }) => {
  await signIn(page, alto)
  await chooseLocale(page, "de")
  const profileRead = (url: URL) => url.pathname === `/api/v1/members/${tenor.id}`
  await page.route(profileRead, (route) => route.fulfill({ status: 500, json: { code: "INTERNAL" } }))

  await page.goto(`/members/${tenor.id}`)
  await expect(page.getByRole("heading", { name: "Etwas ist schiefgelaufen" })).toBeVisible()
  await mark(page)

  await page.unroute(profileRead)
  await page.getByRole("button", { name: "Erneut versuchen" }).click()
  await expect(profile(page)).toBeVisible()
  expect(await marker(page)).toBe("same document")
})

test("a legacy public URL keeps its query and fragment when canonicalized", async ({ page }) => {
  await chooseLocale(page, "en")
  for (const path of ["/en/privacy/", "/en/%70rivacy/"]) {
    await page.goto(`${path}?from=old-link#privacy`)
    await expect(page).toHaveURL(/\/privacy\?from=old-link#privacy$/)
    await expect(page).toHaveTitle(/Privacy/)
  }
})

test("switching accounts in another tab refreshes the session and cached profile", async ({ page, context }) => {
  await signIn(page, alto)
  await page.goto(`/members/${alto.id}`)
  const heading = page.getByRole("heading", { name: alto.name, exact: true })
  const editProfile = page.getByRole("main").getByRole("link", { name: "Account settings" })
  await expect(heading).toBeVisible()
  await expect(editProfile).toBeVisible()
  await mark(page)

  const otherTab = await context.newPage()
  const signedIn = Promise.withResolvers<void>()
  const profileRead = Promise.withResolvers<void>()
  // This tab's reads wait for the new session: the event stream refreshes them all when it connects,
  // and one sent while nobody is signed in would send the tab to the sign-in page. Preloading the
  // settings page reads the session as well.
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/") || url.pathname === "/api/auth/get-session",
    async (route) => {
      await signedIn.promise
      if (new URL(route.request().url()).pathname === `/api/v1/members/${alto.id}`) await profileRead.promise
      await route.continue()
    }
  )
  await context.clearCookies()
  try {
    await signIn(otherTab, tenor)
    signedIn.resolve()
    await expect(heading).toHaveCount(0)
    await expect(editProfile).toHaveCount(0)
    await page.getByRole("button", { name: "My account" }).click()
    await expect(page.getByText(tenor.name, { exact: true })).toBeVisible()
  } finally {
    signedIn.resolve()
    profileRead.resolve()
  }

  await expect(heading).toBeVisible()
  await expect(editProfile).toHaveCount(0)
  expect(await marker(page)).toBe("same document")
})

test("Home opens instantly from News while the Home reads refresh", async ({ page }) => {
  await page.clock.install()
  const homeReads = followReads(page, ["/api/v1/posts/latest", "/api/v1/events"])
  await signIn(page, alto)
  const latestNews = page.getByRole("heading", { name: "Latest news", exact: true })
  const comingUp = page.getByRole("heading", { name: "Coming up", exact: true })
  const newsHeading = page.getByRole("heading", { level: 1, name: "News", exact: true })
  await expect(latestNews).toBeVisible()
  await page.getByRole("main").getByRole("link", { name: "All news" }).click()
  await expect(newsHeading).toBeVisible()
  // Another journey's Event can make Home read again just before the click above. Home wouldn't refresh
  // while that read runs, nor while its answer is fresh.
  await homeReads.answered()
  await page.clock.fastForward(UNTIL_STALE_MS)

  const latestReads = await slowDown(page, "/api/v1/posts/latest")
  const eventsReads = await slowDown(page, "/api/v1/events")
  await startPage(page).click()
  await expect(latestNews).toBeVisible({ timeout: 1_000 })
  await expect(comingUp).toBeVisible({ timeout: 1_000 })
  await expect(skeletons(page)).toHaveCount(0)
  await expect.poll(() => latestReads.count).toBeGreaterThan(0)
  await expect.poll(() => eventsReads.count).toBeGreaterThan(0)
})

test("Home uses a complete cached News feed on its first visit", async ({ page }) => {
  await signIn(page, alto)
  // Make this feed snapshot deterministically complete. A partially loaded feed with fewer than
  // three unread posts cannot establish that there are no older unread posts.
  await page.route(
    (url) => url.pathname === "/api/v1/posts",
    async (route) => {
      const response = await route.fetch()
      const feed = await response.json()
      await route.fulfill({ response, json: { ...feed, items: [], nextCursor: null } })
    }
  )
  // Connecting to live updates marks the feed as out of date, and then Home rightly reads its own list.
  await page.route("**/api/realtime/events", (route) => route.abort())
  const feedReads = followReads(page, ["/api/v1/posts"])
  // A fresh document has the News feed cached and has never loaded Home.
  await page.goto("/news")
  await expect(page.getByRole("heading", { level: 1, name: "News", exact: true })).toBeVisible()
  // Home only uses the feed once its read has been answered.
  await feedReads.answered()
  // Held until Home has shown, so only the cached feed can fill it, however slow the machine is.
  const answer = await holdBack(page, "/api/v1/posts/latest")
  await startPage(page).click()

  await expect(page.getByRole("heading", { name: "Latest news", exact: true })).toBeVisible()
  await expect(page.getByText("No unread posts.")).toBeVisible()
  await expect(skeletons(page)).toHaveCount(0)
  answer()
})

test("Admin navigation cards are usable before attention counts arrive", async ({ page }) => {
  await signIn(page, admin)
  const overviewRead = Promise.withResolvers<void>()
  const requested = Promise.withResolvers<void>()
  await page.route(
    (url) => url.pathname === "/api/v1/admin/overview",
    async (route) => {
      requested.resolve()
      await overviewRead.promise
      await route.fulfill({ json: { attention: { unplaced: 2, board: 0, choirPositions: 0, committees: 0 } } })
    }
  )
  try {
    await page.goto("/admin")
    await requested.promise
    const main = page.getByRole("main")
    await expect(main.getByRole("link", { name: "Choirs and voices", exact: true })).toBeVisible()
    await expect(main.getByRole("link", { name: "Members", exact: true })).toBeVisible()
    await expect(skeletons(page)).toHaveCount(0)
  } finally {
    overviewRead.resolve()
  }
  await expect(page.getByRole("main").getByRole("link", { name: "Choirs and voices 2 unplaced" })).toBeVisible()
})

test("an Admin returning to the member list sees cached Users while a fresh read runs", async ({ page }) => {
  await signIn(page, admin)
  await page.goto("/admin")
  const membersLink = page.getByRole("main").getByRole("link", { name: /^Members/ })
  const member = page.getByText(tenor.email, { exact: true })
  await membersLink.click()
  await expect(member).toBeVisible()
  await page.goBack()
  await expect(membersLink).toBeVisible()
  await page.waitForTimeout(1_500)
  const refreshes = await slowDown(page, "/api/v1/users")
  await membersLink.click()

  await expect(member).toBeVisible({ timeout: 1_000 })
  await expect(skeletons(page)).toHaveCount(0)
  await expect.poll(() => refreshes.count).toBeGreaterThan(0)
})

test("navigating between pages does not request the session again", async ({ page }) => {
  const settingsWarm = page.waitForResponse(
    (response) => response.ok() && new URL(response.url()).pathname === `/api/v1/members/${alto.id}/profile`
  )
  await signIn(page, alto)
  await expect(greeting(page)).toBeVisible()
  // Settings warms its separate account-session query once. Navigation should not reload the session.
  await settingsWarm

  const sessionReads: string[] = []
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/auth/get-session") sessionReads.push(request.url())
  })
  for (const [name, path] of [
    ["News", /\/news$/],
    ["Events", /\/events$/],
    ["Members", /\/members$/]
  ] as const) {
    await primaryNavigation(page).getByRole("link", { name, exact: true }).click()
    await expect(page).toHaveURL(path)
  }
  await page.getByLabel("Find a member").fill(tenor.username)
  await profileLink(page).click()
  await expect(profile(page)).toBeVisible()
  await startPage(page).click()
  await expect(greeting(page)).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`/members/${tenor.id}$`))

  expect(sessionReads).toEqual([])
})

test("main tabs are warm before the first tap on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const loaded = new Set<string>()
  const reads: string[] = []
  const pendingScripts = new Set<Request>()
  let lastScriptActivity = Date.now()
  page.on("response", (response) => {
    if (response.ok()) loaded.add(new URL(response.url()).pathname)
  })
  page.on("request", (request) => {
    if (request.method() === "GET") reads.push(new URL(request.url()).pathname)
    if (request.resourceType() === "script") {
      pendingScripts.add(request)
      lastScriptActivity = Date.now()
    }
  })
  const scriptFinished = (request: Request) => {
    if (pendingScripts.delete(request)) lastScriptActivity = Date.now()
  }
  page.on("requestfinished", scriptFinished)
  page.on("requestfailed", scriptFinished)
  await signIn(page, alto)
  await expect(greeting(page)).toBeVisible()

  const inbox = "/api/v1/conversations"
  const news = "/api/v1/posts"
  const events = "/api/v1/events"
  const ownProfile = `/api/v1/members/${alto.id}`
  const ownHistory = `${ownProfile}/history`
  const ownEditor = `${ownProfile}/profile`
  await expect
    .poll(() =>
      [inbox, news, events, ownProfile, ownHistory, ownEditor, "/api/v1/members"].every((path) => loaded.has(path))
    )
    .toBe(true)
  // The information pages follow the list preloads and load code, not API data. Wait for
  // background scripts to settle, rather than relying on the names of Vite's generated chunks.
  await expect.poll(() => pendingScripts.size === 0 && Date.now() - lastScriptActivity > 1_000).toBe(true)
  // Only the list pages, a few Conversations, and the caller's own profile and settings: no other records or Admin reads.
  expect(
    reads.filter(
      (path) =>
        /^\/api\/v1\/(posts|events|members)\//.test(path) &&
        ![ownProfile, ownHistory, ownEditor, `${news}/unread`, `${news}/latest`, `${news}/drafts`].includes(path)
    )
  ).toEqual([])
  expect(reads.filter((path) => path.startsWith("/api/v1/admin") || path === "/api/v1/users")).toEqual([])

  await slowDown(page, inbox)
  await slowDown(page, news)
  const bar = page.getByRole("navigation", { name: "Quick access" })
  await bar.getByRole("link", { name: /Messages$/ }).click()
  await expect(page.getByRole("heading", { name: "Messages", level: 1 })).toBeVisible({ timeout: 1_000 })
  await expect(skeletons(page)).toHaveCount(0)
  await bar.getByRole("link", { name: /News$/ }).click()
  await expect(page.getByRole("heading", { name: "News", level: 1 })).toBeVisible({ timeout: 1_000 })
  await expect(skeletons(page)).toHaveCount(0)

  // Any cold code load would exceed the navigation deadline. Click without pointer intent so
  // these journeys prove background warming rather than the Link's hover preloading.
  await page.route("**/assets/**", async (route) => {
    if (route.request().resourceType() === "script") {
      await new Promise((resolve) => setTimeout(resolve, SLOW_API_MS))
    }
    await route.continue().catch(() => {})
  })
  await slowDown(page, ownEditor)
  await slowDown(page, "/api/auth/get-session")
  await bar.getByRole("link", { name: "Profile", exact: true }).evaluate((link: HTMLAnchorElement) => link.click())
  await page
    .getByRole("main")
    .getByRole("link", { name: "Account settings" })
    .evaluate((link: HTMLAnchorElement) => link.click())
  await expect(page.getByRole("combobox", { name: "Language" })).toBeVisible({ timeout: 1_000 })
  await expect(skeletons(page)).toHaveCount(0)

  await bar.getByRole("link", { name: "Home", exact: true }).click()
  for (const name of ["Privacy policy", "Support", "Release history"]) {
    await page.getByRole("link", { name, exact: true }).evaluate((link: HTMLAnchorElement) => link.click())
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible({ timeout: 1_000 })
    await page.getByRole("link", { name: "Go to the start page" }).click()
    await expect(greeting(page)).toBeVisible()
  }
})

test("Support, Privacy and Release history reveal on app links but not native history traversal", async ({
  page,
  browser
}) => {
  const { moves, loadingArrivals, forget } = await recordPageMoves(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, alto)
  for (const [name, path] of [
    ["Support", "/support"],
    ["Privacy policy", "/privacy"],
    ["Release history", "/changelog"]
  ] as const) {
    await forget()
    await page.getByRole("link", { name, exact: true }).click()
    await expect(page).toHaveURL(path)
    const heading = page.getByRole("heading", { name, level: 1 })
    await expect(heading).toBeVisible()
    const content = page.getByRole("main").locator("[data-reveal-motion]").filter({ has: heading })
    // For a cold route, its loading screen arrives instead of revealing the loaded content.
    await expect
      .poll(async () => {
        const revealed = (await content.getAttribute("data-reveal-motion")) === "enabled"
        return Number(revealed) + ((await loadingArrivals()) ?? []).length + ((await moves()) ?? []).length
      })
      .toBe(1)
    await forget()
    await page.goBack()
    await expect(greeting(page)).toBeVisible()
    await page.goForward()
    await expect(page).toHaveURL(path)
    await expect(heading).toBeVisible()
    await expect(content).toHaveAttribute("data-reveal-motion", "none")
    expect(await moves()).toEqual([])
    expect(await loadingArrivals()).toEqual([])
    await page.goBack()
    await expect(greeting(page)).toBeVisible()
  }

  const publicContext = await browser.newContext()
  try {
    const visitor = await publicContext.newPage()
    await chooseLocale(visitor, "en")
    await visitor.goto("/support")
    const supportHeading = visitor.getByRole("heading", { name: "Support", level: 1 })
    await expect(supportHeading).toBeVisible()
    const content = visitor.getByRole("main").locator("[data-reveal-motion]").filter({ has: supportHeading })
    await expect(content).toHaveAttribute("data-reveal-motion", "enabled")
    // The public Help page links to the login page. Browser Back must restore it without a second reveal.
    await visitor.getByRole("link", { name: "Sign in to Hub", exact: true }).click({ timeout: 15_000 })
    await expect(visitor).toHaveURL("/login")
    await visitor.goBack()
    await expect(visitor).toHaveURL("/support")
    await expect(supportHeading).toBeVisible()
    await expect(content).toHaveAttribute("data-reveal-motion", "none")
  } finally {
    await publicContext.close()
  }
})

test("home shortcuts use the current environment and keep the widget grid on mobile and desktop", async ({ page }) => {
  let environment = "development"
  await page.route("**/api/health", (route) => route.fulfill({ json: { status: "ok", version: "test", environment } }))
  await signIn(page, alto)
  const shortcuts = page.getByRole("navigation", { name: "Home shortcuts" })
  for (const [tier, prefix] of [
    ["development", "dev-"],
    ["staging", "staging-"],
    ["production", ""]
  ]) {
    environment = tier
    await page.reload()
    await expect(shortcuts.getByRole("link", { name: "Klokkylen" })).toHaveAttribute(
      "href",
      `https://${prefix}klokkylen.chalmerssangkor.se`
    )
    await expect(shortcuts.getByRole("link", { name: "Utantill" })).toHaveAttribute(
      "href",
      `https://${prefix}utantill.chalmerssangkor.se`
    )
    await expect(shortcuts.getByRole("link")).toHaveCount(6)
  }

  for (const [width, columns] of [
    [390, 2],
    [1024, 3]
  ]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await shortcuts.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length)).toBe(
      columns
    )
  }

  environment = "test"
  await page.reload()
  await expect(greeting(page)).toBeVisible()
  await expect(shortcuts.getByRole("link", { name: "Klokkylen" })).toHaveCount(0)
  await expect(shortcuts.getByRole("link", { name: "Utantill" })).toHaveCount(0)
  for (const name of ["Members", "Privacy policy", "Support", "Release history"]) {
    await expect(shortcuts.getByRole("link", { name, exact: true })).toBeVisible()
  }
  await shortcuts.getByRole("link", { name: "Members", exact: true }).click()
  await expect(directory(page)).toBeVisible()
})

test("release history shows published notes and returns to Home", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page, alto)
  await mark(page)
  await page.getByRole("link", { name: "Release history", exact: true }).click()
  await expect(page).toHaveURL(/\/changelog$/)
  await expect(page.getByRole("heading", { name: "Release history", level: 1 })).toBeVisible()
  await expect(
    page.getByRole("heading", { name: new RegExp(`v${firstRelease.version.replaceAll(".", "\\.")}`) })
  ).toBeVisible()
  await page.getByRole("link", { name: "Go to the start page" }).click()
  await expect(greeting(page)).toBeVisible()
  expect(await marker(page)).toBe("same document")
})

test("a link preloaded on intent opens without a loading state", async ({ page }) => {
  await signIn(page, alto)
  // A fresh document, so no profile is cached yet.
  await page.goto(tenorsDirectory)
  await expect(profileLink(page)).toBeVisible()

  const profilePath = `/api/v1/members/${tenor.id}`
  const preloaded = page.waitForResponse((response) => new URL(response.url()).pathname === profilePath)
  await profileLink(page).hover()
  await preloaded
  // Any read the page still waited for would now keep it loading.
  await slowDown(page, profilePath)
  await profileLink(page).click()

  await expect(page).toHaveURL(new RegExp(`/members/${tenor.id}$`))
  await expect(profile(page)).toBeVisible({ timeout: 1_000 })
  await expect(skeletons(page)).toHaveCount(0)
})

/**
 * An Admin broadcast as the API's worker delivers it, queued straight into the outbox: no request
 * wakes delivery, so the worker finds it on its own. The Messaging and Posts journeys cover
 * real-time events refreshing feature pages: a Conversation, the News feed and its unread badge.
 */
test("a real-time event updates an open page without a reload", async ({ page }) => {
  test.skip(!process.env.REDIS_URL && !process.env.E2E_STACK, "Real-time delivery needs Redis (REDIS_URL).")
  const connected = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/realtime/events" && response.status() === 200
  )
  await signIn(page, alto)
  await expect(greeting(page)).toBeVisible()
  await connected
  await page.evaluate(() => Object.assign(window, { journeyMarker: "same document" }))

  const message = `Rehearsal moved ${Date.now()}`
  const {
    rows: [queued]
  } = await sql(
    `insert into activity_delivery (user_id, change, body, href, push_after)
     values ($1, $2, $3, '/', now() + interval '8 seconds') returning id`,
    [
      alto.id,
      { kind: "notification.created", toast: { title: { key: "notification" }, description: message } },
      message
    ]
  )

  await expect(page.getByText(message)).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText("Notification", { exact: true })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { journeyMarker?: string }).journeyMarker)).toBe(
    "same document"
  )
  // The visible toast acknowledged the notification, so no Web Push fallback follows.
  await expect
    .poll(async () => (await sql(`select acknowledged_at from activity_delivery where id = $1`, [queued.id])).rows[0])
    .toEqual({ acknowledged_at: expect.any(Date) })
})

test("a deactivated member whose session survives settles on sign-in from a deep link", async ({ page, users }) => {
  const stranded = await users.create("Stranded Stig")
  await signIn(page, stranded)
  await expect(page.getByRole("heading", { level: 1, name: `Hi ${stranded.name.split(" ")[0]}` })).toBeVisible()
  // Deactivated without Better Auth ending the session, and with no account-status event.
  await page.route(
    (url) => url.pathname.startsWith("/api/realtime/"),
    (route) => route.abort()
  )
  await sql(`update "user" set banned = true where id = $1`, [stranded.id])

  const requests: string[] = []
  page.on("request", (request) => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith("/api/")) requests.push(pathname)
  })
  await page.goto("/members")

  await expect(page).toHaveURL(/\/login/)
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible()
  const settled = requests.length
  await page.waitForTimeout(3_000)
  await expect(page).toHaveURL(/\/login/)
  expect(requests.length).toBe(settled)
  expect(requests.filter((path) => path === "/api/auth/get-session").length).toBeLessThanOrEqual(3)
})

test("a member deactivated while the app is open is signed out without a reload", async ({ page, users }) => {
  test.skip(!process.env.REDIS_URL && !process.env.E2E_STACK, "Real-time delivery needs Redis (REDIS_URL).")
  const leaving = await users.create("Leaving Lea")
  const connected = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/realtime/events" && response.status() === 200
  )
  await signIn(page, leaving)
  await expect(page.getByRole("heading", { level: 1, name: `Hi ${leaving.name.split(" ")[0]}` })).toBeVisible()
  await connected

  // As an Admin's deactivation does (Better Auth's banUser ends the User's sessions). The stream
  // rechecks the session at least every 15 seconds.
  await sql(`update "user" set banned = true where id = $1`, [leaving.id])
  await sql(`delete from session where user_id = $1`, [leaving.id])

  await expect(page).toHaveURL(/\/login/, { timeout: 25_000 })
})
