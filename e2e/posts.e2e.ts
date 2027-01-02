import { type Browser, expect, type Page, test } from "@playwright/test"
import { chooseLocale, fixtures, holdBack, mark, marker, primaryNavigation, signIn, skeletons, sql } from "./support"

const { author, listener, admin, tenor } = fixtures

// Sign-in is rate limited in the stack, so the journeys share each member's one signed-in page.
test.describe.configure({ mode: "serial" })

const realtime = Boolean(process.env.REDIS_URL || process.env.E2E_STACK)

// Groups of this run's own, so a stack that ran the journeys before holds no Group of the same name.
const run = Date.now().toString(36)
const choirName = `Journey Choir ${run}`
const gigName = `Journey Gig ${run}`

let writing: Page
let listening: Page
let coEditing: Page
let outside: Page
/** The personal Post the first journey publishes. */
let personalPost: string

async function signedInPage(browser: Browser, user: { email: string }) {
  const page = await (await browser.newContext()).newPage()
  await signIn(page, user)
  return page
}

test.beforeAll(async ({ browser }) => {
  // The audience is a Choir of the author and the listener; the author also leads a gig group,
  // whose Posts they publish as that Group.
  const choir = await sql(`insert into "group" (name, type) values ($1, 'choir') returning id`, [choirName])
  const choirId = choir.rows[0].id
  await sql(`insert into choir (group_id) values ($1)`, [choirId])
  const gig = await sql(`insert into "group" (name, type) values ($1, 'gig-group') returning id`, [gigName])
  const gigId = gig.rows[0].id
  await sql(
    `insert into choir_placement (user_id, choir_id, start_date) values ($1, $3, '2020-01-01'), ($2, $3, '2020-01-01')`,
    [author.id, listener.id, choirId]
  )
  await sql(
    `insert into direct_membership (user_id, group_id, start_date, voice) values ($1, $2, '2020-01-01', 'B2')`,
    [author.id, gigId]
  )
  await sql(
    `insert into position_appointment (user_id, position_code, context_group_id, start_date)
     values ($1, 'gigledare', $2, '2020-01-01')`,
    [author.id, gigId]
  )
  await sql(`insert into voice_capability (user_id, voice) values ($1, 'B2') on conflict do nothing`, [listener.id])
  writing = await signedInPage(browser, author)
  listening = await signedInPage(browser, listener)
  coEditing = await signedInPage(browser, admin)
  outside = await signedInPage(browser, tenor)
})

test.afterAll(async () => {
  for (const page of [writing, listening, coEditing, outside]) await page.context().close()
})

const newsLink = (page: Page) => primaryNavigation(page).getByRole("link", { name: /^News/ })

/** Chooses the audience for the selected publisher. */
async function address(page: Page, { kind, name }: { kind: "Choir" | "Can sing"; name: string }) {
  await page.getByRole("button", { name: "Audience", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Edit audience" })
  await expect(dialog.getByRole("combobox", { name: "Publish as" })).toHaveCount(0)
  await dialog.getByRole("radio", { name: kind, exact: true }).click()
  await dialog.getByRole("checkbox", { name, exact: true }).click()
  await dialog.getByRole("button", { name: "Done" }).click()
  await expect(dialog).toBeHidden()
}

async function write(page: Page, title: string, text: string) {
  await page.getByLabel("Title").fill(title)
  await page.getByRole("textbox", { name: "Post" }).click()
  await page.keyboard.type(text)
}

test("a member with only their own publishing identity opens the editor directly", async () => {
  await listening.goto("/news")
  await listening.getByRole("button", { name: "Write a post" }).click()
  await expect(listening).toHaveURL(/\/news\/new\?publisher=personal$/)
  await expect(listening.getByRole("dialog", { name: "Publish as" })).toHaveCount(0)
  await expect(listening.getByLabel("Title")).toBeVisible()
})

test("a member publishes to a Choir; its singers see the Post unread, live, and others never see it", async () => {
  const title = `Rehearsal moves to the crypt ${run}`
  await listening.goto("/")
  await mark(listening)

  const releaseOptions = await holdBack(writing, "/api/v1/posts/compose-options")
  await writing.goto("/news?query=crypt")
  await expect(writing.getByRole("button", { name: "Drafts", exact: true })).toHaveCount(0)
  const create = writing.getByRole("button", { name: "Write a post" })
  await create.click()
  // A cold options request never navigates to the editor or shows its loading skeleton.
  await expect(writing).toHaveURL(/\/news\?query=crypt$/)
  await expect(writing.getByRole("heading", { level: 1, name: "News" })).toBeVisible()
  releaseOptions()
  const publisher = writing.getByRole("dialog", { name: "Publish as" })
  await expect(publisher).toBeVisible()
  await expect(writing).toHaveURL(/\/news\?query=crypt$/)
  await publisher.getByRole("button", { name: "Close" }).click()
  await expect(publisher).toBeHidden()
  await expect(writing).toHaveURL(/\/news\?query=crypt$/)
  await expect(create).toBeFocused()
  await create.click()
  await expect(publisher).toBeVisible()
  await expect(writing.getByLabel("Title")).toHaveCount(0)
  await publisher.getByRole("button", { name: "Myself" }).click()
  await expect(publisher).toBeHidden()
  await expect(writing.getByRole("heading", { level: 1, name: "Write a post" })).toBeVisible()
  await expect(writing).toHaveURL(/\/news\/new\?publisher=personal$/)
  await writing.goBack()
  await expect(writing).toHaveURL(/\/news\?query=crypt$/)
  await expect(publisher).toHaveCount(0)
  await create.click()
  await publisher.getByRole("button", { name: "Myself" }).click()
  await write(writing, title, "Bring warm clothes.")
  // A Post without an audience cannot be published, and the Member keeps what they wrote.
  await writing.getByRole("button", { name: "Publish", exact: true }).click()
  await expect(writing.getByText("Choose an audience for this post.")).toBeVisible()
  await expect(writing.getByLabel("Title")).toHaveValue(title)

  await address(writing, { kind: "Can sing", name: "B2" })
  await writing.getByRole("button", { name: "Publish", exact: true }).click()
  await expect(writing).toHaveURL(/\/news\/[0-9a-f-]+$/)
  personalPost = new URL(writing.url()).pathname
  await expect(writing.getByRole("heading", { level: 1, name: title })).toBeVisible()
  await expect(
    writing.getByRole("group", { name: "Audience" }).getByTitle("Can sing B2").getByText("B2", { exact: true })
  ).toBeVisible()
  await expect(writing.getByRole("group", { name: "Audience" })).toContainText("Active")
  await expect(writing.getByRole("group", { name: "Audience" })).not.toContainText("Membership ·")
  await expect(newsLink(writing)).not.toContainText("unread")

  // Without Redis nothing is pushed to the open page; opening it again reads the new state.
  if (!realtime) await listening.reload()
  const latestPost = listening.getByRole("main").getByRole("link", { name: new RegExp(title) })
  await expect(latestPost).toBeVisible({ timeout: 20_000 })
  await expect(latestPost).toHaveAttribute("href", personalPost)
  await expect(newsLink(listening)).toContainText("1 unread", { timeout: 20_000 })
  if (realtime) expect(await marker(listening)).toBe("same document")
  await newsLink(listening).click()
  const card = listening.getByRole("listitem").filter({ hasText: title })
  await expect(card.getByRole("img", { name: "Unread" })).toBeVisible()
  await expect(card).toContainText(`${author.name} ·`)
  await expect(
    card.getByRole("group", { name: "Audience" }).getByTitle("Can sing B2").getByText("B2", { exact: true })
  ).toBeVisible()
  await expect(card.getByRole("group", { name: "Audience" })).not.toContainText("Active")
  const postReadPath = `/api/v1/posts/${personalPost.split("/").at(-1)}/read`
  const releaseRead = await holdBack(listening, postReadPath)
  const readRequested = listening.waitForRequest((request) => new URL(request.url()).pathname === postReadPath)
  await card.getByRole("link").click()
  await readRequested
  await expect(listening.getByRole("heading", { level: 1, name: title })).toBeVisible()
  await expect(listening.getByText("Bring warm clothes.")).toBeVisible()
  await expect(newsLink(listening)).not.toContainText("unread")
  await expect(listening.getByRole("button", { name: "Post actions" })).toHaveCount(0)
  await listening.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "News" }).click()
  await expect(card.getByRole("img", { name: "Unread" })).toHaveCount(0)
  const readConfirmed = listening.waitForResponse((response) => new URL(response.url()).pathname === postReadPath)
  releaseRead()
  await readConfirmed
  await listening.goto("/")
  await expect(listening.getByRole("main").getByRole("link", { name: new RegExp(title) })).toHaveCount(0)

  // A member outside the audience finds nothing, not even by the Post's own address.
  await outside.goto("/news")
  await expect(outside.getByRole("heading", { level: 1, name: "News" })).toBeVisible()
  await expect(outside.getByText(title)).toHaveCount(0)
  await outside.goto(personalPost)
  await expect(outside.getByRole("heading", { name: "Page not found" })).toBeVisible()

  await coEditing.goto("/news")
  await expect(coEditing.getByText(title, { exact: true })).toHaveCount(0)
  await coEditing.goto("/admin")
  await coEditing.locator('a[href="/admin/all-posts"]').click()
  await expect(coEditing.getByRole("heading", { name: "All Posts", exact: true, level: 1 })).toBeVisible()
  const adminCard = coEditing.getByRole("listitem").filter({ hasText: title })
  await expect(adminCard).toBeVisible()
  await expect(adminCard.getByRole("img", { name: "Unread" })).toHaveCount(0)
  await adminCard.getByRole("link").click()
  await expect(coEditing.getByRole("heading", { name: title, exact: true, level: 1 })).toBeVisible()
  await outside.goto("/admin/all-posts")
  await expect(outside.getByRole("heading", { name: "No access" })).toBeVisible()
})

test("a member shows a Choir's Post to everyone, for whom it is never unread, and takes that back", async () => {
  await sql(
    `insert into association_membership (user_id,status,start_date) values ($1,'active','2020-01-01') on conflict do nothing`,
    [tenor.id]
  )
  async function showTo(enabled: boolean) {
    await writing.goto(`${personalPost}/edit`)
    await writing.getByRole("button", { name: "Preferences" }).click()
    const dialog = writing.getByRole("dialog", { name: "Visibility" })
    const csk = dialog.getByRole("switch", { name: "CSK" })
    await expect(csk).toBeChecked({ checked: !enabled })
    await csk.click()
    for (const name of ["MK", "DK", "KK"]) {
      const choir = dialog.getByRole("switch", { name })
      await expect(choir).toBeChecked({ checked: enabled })
      if (enabled) await expect(choir).toBeDisabled()
      else await expect(choir).toBeEnabled()
    }
    await dialog.getByRole("button", { name: "Done" }).click()
    await expect(dialog).toBeHidden()
    await writing.getByRole("button", { name: "Save changes", exact: true }).click()
    await expect(writing).toHaveURL(personalPost)
  }

  await showTo(true)
  await outside.goto("/news")
  const card = outside.getByRole("listitem").filter({ hasText: "Rehearsal moves to the crypt" })
  await expect(card).toBeVisible()
  await expect(card).not.toContainText("Membership · Active")
  await expect(card.getByRole("img", { name: "Unread" })).toHaveCount(0)
  await card.getByRole("link").click()
  await expect(outside.getByRole("heading", { level: 1 })).toContainText("Rehearsal moves")
  await expect(outside.getByText("Everyone in CSK can read it", { exact: true })).toHaveCount(0)

  await showTo(false)
  await outside.goto(personalPost)
  await expect(outside.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible()
})

test("an Admin pins a choir Post once, its audience sees it, and replacement needs confirmation", async () => {
  const choir = await sql('select id from "group" where name = $1', [choirName])
  async function publishToChoir(title: string) {
    const inserted = await sql(
      `with inserted as (insert into post (original_locale, status, audience_all, author_id, published_at, first_published_at)
     values ('en', 'Published', false, $2, now(), now()) returning id)
     insert into post_content (post_id, locale, title, body) select id, 'en', $1, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"New notice"}]}]}'::jsonb from inserted returning post_id as id`,
      [title, admin.id]
    )
    const id: string = inserted.rows[0].id
    await sql("insert into post_target (post_id, group_id) values ($1, $2)", [id, choir.rows[0].id])
    return id
  }
  const firstId = await publishToChoir("First pinned notice")
  const firstPost = `/news/${firstId}`

  await coEditing.goto(firstPost)
  await coEditing.getByRole("button", { name: "Post actions" }).click()
  await coEditing.getByRole("menuitem", { name: "Pin post", exact: true }).click()
  await coEditing.getByRole("button", { name: "Post actions" }).click()
  await expect(coEditing.getByRole("menuitem", { name: "Unpin post", exact: true })).toBeVisible()
  await coEditing.keyboard.press("Escape")
  await listening.goto("/news")
  const pinned = listening.getByRole("heading", { name: "Pinned", exact: true })
  await expect(pinned).toBeVisible()
  await expect(listening.locator(`a[href="${firstPost}"]`)).toHaveCount(1)
  await expect(pinned.locator("..").locator(`a[href="${firstPost}"]`)).toBeVisible()
  await outside.goto("/news")
  await expect(outside.locator(`a[href="${firstPost}"]`)).toHaveCount(0)
  await listening.goto(firstPost)
  await expect(listening.getByRole("button", { name: "Post actions" })).toHaveCount(0)

  const secondId = await publishToChoir("Second pinned notice")
  await coEditing.goto(`/news/${secondId}`)
  await coEditing.getByRole("button", { name: "Post actions" }).click()
  await coEditing.getByRole("menuitem", { name: "Pin post", exact: true }).click()
  const replace = coEditing.getByRole("alertdialog", { name: "Replace the oldest pin?" })
  await expect(replace).toContainText("First pinned notice")
  await replace.getByRole("button", { name: "Replace pin" }).click()
  await coEditing.getByRole("button", { name: "Post actions" }).click()
  await expect(coEditing.getByRole("menuitem", { name: "Unpin post", exact: true })).toBeVisible()
  await coEditing.keyboard.press("Escape")
  await listening.goto("/news")
  await expect(pinned.locator("..").getByText("Second pinned notice")).toBeVisible()
  await expect(pinned.locator("..").locator(`a[href="${firstPost}"]`)).toHaveCount(0)
  const secondCard = listening.getByRole("listitem").filter({ hasText: "Second pinned notice" })
  await expect(secondCard.getByRole("img", { name: "Unread" })).toBeVisible()
  const failed = Promise.withResolvers<void>()
  const secondReadPath = `/api/v1/posts/${secondId}/read`
  await listening.route(
    (url) => url.pathname === secondReadPath,
    async (route) => {
      await failed.promise
      await route.fulfill({ status: 500, json: {} })
    }
  )
  const secondRequested = listening.waitForRequest((request) => new URL(request.url()).pathname === secondReadPath)
  await secondCard.getByRole("link").click()
  await secondRequested
  await expect(newsLink(listening)).not.toContainText("unread")
  await listening.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "News" }).click()
  await expect(secondCard.getByRole("img", { name: "Unread" })).toHaveCount(0)
  failed.resolve()
  await expect(secondCard.getByRole("img", { name: "Unread" })).toBeVisible()
  await expect(newsLink(listening)).toContainText("1 unread")
  await coEditing.getByRole("button", { name: "Post actions" }).click()
  await coEditing.getByRole("menuitem", { name: "Unpin post", exact: true }).click()
  await coEditing.getByRole("button", { name: "Post actions" }).click()
  await expect(coEditing.getByRole("menuitem", { name: "Pin post", exact: true })).toBeVisible()
  await coEditing.keyboard.press("Escape")
  // These Posts belong only to this journey; later ones count what is in the feed.
  await sql("delete from post where id in ($1, $2)", [firstId, secondId])
})

test("searching the feed finds a Post by a word in its text", async () => {
  await listening.goto("/news")
  await listening.getByLabel("Search posts").fill("warm clothes")
  await listening.getByRole("button", { name: "Search", exact: true }).click()
  await expect(listening).toHaveURL(/\?query=warm\+clothes/)
  await expect(listening.getByRole("listitem").filter({ hasText: `Rehearsal moves to the crypt ${run}` })).toBeVisible()

  await listening.goto(`/news?query=warm+clothes&query=nothing${run}matches`)
  await expect(listening.getByLabel("Search posts")).toHaveValue("warm clothes")
  await expect(listening.getByRole("listitem").filter({ hasText: `Rehearsal moves to the crypt ${run}` })).toBeVisible()

  await listening.getByLabel("Search posts").fill(`nothing${run}matches`)
  await listening.getByRole("button", { name: "Search", exact: true }).click()
  await expect(listening.getByText("No matching posts")).toBeVisible()
  await listening.getByRole("link", { name: "Clear search" }).click()
  await expect(listening).toHaveURL(/\/news$/)
})

test("saving over someone else's newer change keeps the Member's text and says what happened", async () => {
  await writing.goto(`${personalPost}/edit`)
  await expect(writing.getByRole("heading", { level: 1, name: "Edit post" })).toBeVisible()
  // Another tab saves first.
  await sql(`update post set revision = revision + 1 where id = $1`, [personalPost.split("/").at(-1)])
  await writing.getByLabel("Title").fill(`A stale edit ${run}`)
  await writing.getByRole("button", { name: "Save changes" }).click()
  await expect(writing.getByText(/^Someone changed this post\./)).toBeVisible()
  await expect(writing.getByRole("link", { name: "Open latest version" })).toBeVisible()
  await expect(writing.getByLabel("Title")).toHaveValue(`A stale edit ${run}`)
})

test("recalling a personal Post drops the old editor revision before immediately discarding its Draft", async () => {
  const title = `Recall and discard ${run}`
  const { rows } = await sql(
    `with inserted as (insert into post (original_locale, status, audience_all, author_id, published_at, first_published_at)
     values ('en', 'Published', true, $2, now(), now()) returning id)
     insert into post_content (post_id, locale, title, body) select id, 'en', $1, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"An old notice"}]}]}'::jsonb from inserted returning post_id as id`,
    [title, author.id]
  )
  const id = rows[0].id as string
  await writing.goto(`/news/${id}`)
  await writing.getByRole("button", { name: "Post actions" }).click()
  await writing.getByRole("menuitem", { name: "Edit", exact: true }).click()
  await expect(writing.getByRole("heading", { name: "Edit post", exact: true })).toBeVisible()
  await writing.getByRole("link", { name: "Cancel", exact: true }).click()
  await writing.getByRole("button", { name: "Post actions" }).click()
  await writing.getByRole("menuitem", { name: "Unpublish", exact: true }).click()
  await writing.getByRole("alertdialog").getByRole("button", { name: "Unpublish", exact: true }).click()
  await expect(writing).toHaveURL(/\/news$/)

  const editPath = `/api/v1/posts/${id}/edit`
  const releaseEdit = await holdBack(writing, editPath)
  const requested = writing.waitForRequest((request) => new URL(request.url()).pathname === editPath)
  try {
    await writing.getByRole("button", { name: "Drafts", exact: true }).click()
    await writing.getByRole("link", { name: new RegExp(title) }).click()
    await requested
    // The warm, published editor must not mount while the recalled read is held.
    await expect(writing.getByRole("heading", { name: "Edit post", exact: true })).toHaveCount(0)
  } finally {
    releaseEdit()
  }
  await expect(writing.getByRole("heading", { name: "Edit draft", exact: true })).toBeVisible()
  await writing.getByRole("button", { name: "Discard draft", exact: true }).click()
  await writing.getByRole("alertdialog").getByRole("button", { name: "Discard draft", exact: true }).click()
  await expect(writing).toHaveURL(/\/news$/)
  const discarded = await sql("select status from post where id = $1", [id])
  expect(discarded.rows[0].status).toBe("Discarded")
})

test("a Group's recalled Post is shared with its co-editors, who can revise and republish it", async () => {
  const title = `Gig at the harbour ${run}`
  await listening.goto("/news")
  await mark(listening)
  await writing.goto("/news/new")
  await writing.getByRole("dialog", { name: "Publish as" }).getByRole("button", { name: gigName }).click()
  await address(writing, { kind: "Choir", name: choirName })
  await write(writing, title, "Meet at the north pier.")
  await writing.getByRole("button", { name: "Publish", exact: true }).click()
  await expect(writing.getByRole("heading", { level: 1, name: title })).toBeVisible()

  // The open feed shows the new Post without a reload. Readers see the Group, not who wrote it.
  if (!realtime) await listening.reload()
  const card = listening.getByRole("listitem").filter({ hasText: title })
  await expect(card).toBeVisible({ timeout: 20_000 })
  if (realtime) expect(await marker(listening)).toBe("same document")
  await expect(card).toContainText(gigName)
  await expect(card).not.toContainText(author.name)

  await writing.getByRole("button", { name: "Post actions" }).click()
  await writing.getByRole("menuitem", { name: "Unpublish", exact: true }).click()
  await writing.getByRole("alertdialog").getByRole("button", { name: "Unpublish" }).click()
  await expect(writing).toHaveURL(/\/news$/)
  await expect(writing.getByText("Post unpublished")).toBeVisible()
  await writing.getByRole("button", { name: "Drafts", exact: true }).click()
  await expect(writing.getByRole("link", { name: new RegExp(`${title}\\s*Recalled`) })).toBeVisible()
  await listening.reload()
  await expect(listening.getByText(title)).toHaveCount(0)

  await coEditing.goto("/news")
  await coEditing.getByRole("button", { name: "Drafts", exact: true }).click()
  const shared = coEditing.getByRole("link", { name: new RegExp(`${title}\\s*Recalled`) })
  await shared.click()
  await expect(coEditing.getByRole("heading", { level: 1, name: "Edit recalled group post" })).toBeVisible()
  await coEditing.getByLabel("Title").fill(`${title} (new time)`)
  await coEditing.getByRole("button", { name: "Publish", exact: true }).click()
  await expect(coEditing.getByRole("heading", { level: 1, name: `${title} (new time)` })).toBeVisible()
  await expect(coEditing.getByText(`Last edited by ${admin.name}`)).toBeVisible()
  await expect(coEditing.getByText(`Posted by ${author.name}`)).toHaveCount(0)

  await listening.goto("/news")
  await expect(listening.getByRole("listitem").filter({ hasText: `${title} (new time)` })).toBeVisible()
})

test("scrolling the last post into view loads the next page automatically", async () => {
  const keyword = `paging${run}`
  const body = {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "A pagination fixture." }] }]
  }
  const choir = await sql('select id from "group" where name = $1', [choirName])
  const inserted = await sql(
    `with fixture as (select gen_random_uuid() id, $1 || ' ' || number title, $2::jsonb body, now() - number * interval '1 second' at
     from generate_series(1, 21) as number), inserted as (
       insert into post(id, original_locale, author_id, audience_all, status, published_at, first_published_at)
       select id, 'en', $3, false, 'Published', at, at from fixture returning id)
     insert into post_content(post_id, locale, title, body)
     select fixture.id, 'en', title, body from fixture join inserted using (id) returning post_id as id, title`,
    [keyword, JSON.stringify(body), author.id]
  )
  for (const row of inserted.rows)
    await sql("insert into post_target (post_id, group_id) values ($1, $2)", [row.id, choir.rows[0].id])
  await listening.setViewportSize({ width: 390, height: 844 })
  await listening.goto(`/news?query=${keyword}`)
  const last = listening.getByRole("listitem").filter({ hasText: `${keyword} 20` })
  await expect(last).toBeVisible()
  await expect(listening.getByText(`${keyword} 21`, { exact: true })).toHaveCount(0)
  await last.scrollIntoViewIfNeeded()
  await expect(listening.getByText(`${keyword} 21`, { exact: true })).toBeVisible()
})

test("a Post opens from the feed before its own read answers, which then brings the controls or refuses it", async () => {
  const title = `Opens at once ${run}`
  const text = `All of the text ${run}`
  const body = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }
  const inserted = await sql(
    `with inserted as (insert into post (original_locale, author_id, audience_all, status, published_at, first_published_at)
     values ('en', $3, true, 'Published', now(), now()) returning id)
     insert into post_content (post_id, locale, title, body) select id, 'en', $1, $2::jsonb from inserted returning post_id as id`,
    [title, JSON.stringify(body), author.id]
  )
  const id = inserted.rows[0].id
  const readPath = `/api/v1/posts/${id}`
  const post = writing.getByRole("article")
  const edit = writing.getByRole("main").getByRole("button", { name: "Post actions" })

  await writing.goto(`/news?query=${encodeURIComponent(title)}`)
  const answer = await holdBack(writing, readPath)
  const markedRead = writing.waitForRequest((request) => new URL(request.url()).pathname === `${readPath}/read`)
  await writing.getByRole("link", { name: new RegExp(title) }).click()
  await expect(post.getByRole("heading", { level: 1, name: title })).toBeVisible()
  await expect(post.getByText(text)).toBeVisible()
  await expect(skeletons(writing)).toHaveCount(0)
  await expect(writing).toHaveTitle(new RegExp(title))
  await expect(edit).toHaveCount(0)
  await markedRead
  // The feed is gone, not kept hidden behind the Post.
  await expect(writing.getByText(text)).toHaveCount(1)
  answer()
  await expect(edit).toBeVisible()
  await expect(post.getByText(text)).toBeVisible()

  // A feed that still lists a Post the reader may no longer see ends on the same page as its address does.
  await writing.goto(`/news?query=${encodeURIComponent(title)}`)
  await writing.route(
    (url) => url.pathname === readPath,
    (route) => route.fulfill({ status: 404, json: { code: "NOT_FOUND" } })
  )
  await writing.getByRole("link", { name: new RegExp(title) }).click()
  await expect(writing.getByRole("heading", { name: "Page not found" })).toBeVisible()
  await expect(post).toHaveCount(0)
})

test("authors can add a translation and readers see their browser language or original fallback", async () => {
  const english = `Multilingual notice ${run}`
  const swedish = `Flerspråkigt meddelande ${run}`
  await chooseLocale(writing, "en")
  await writing.goto("/news/new?publisher=personal")
  await expect(writing.getByRole("combobox", { name: "Original language" })).toContainText("English")
  await address(writing, { kind: "Choir", name: choirName })
  await write(writing, english, "We rehearse on Saturday.")
  await writing.getByRole("button", { name: "Add Svenska" }).click()
  await write(writing, swedish, "Vi repar på lördag.")
  await writing.getByRole("button", { name: "English", exact: true }).click()
  await expect(writing.getByLabel("Title")).toHaveValue(english)
  await writing.getByRole("button", { name: "Publish", exact: true }).click()
  await expect(writing).toHaveURL(/\/news\/[0-9a-f-]+$/)
  const link = new URL(writing.url()).pathname
  await sql(
    `insert into user_preferences (user_id, preferences) values ($1,'{"locale":"en"}'::jsonb)
    on conflict (user_id) do update set preferences = user_preferences.preferences || excluded.preferences`,
    [listener.id]
  )
  await chooseLocale(listening, "sv")
  await listening.goto(link)
  await expect(listening.getByRole("heading", { name: swedish, exact: true })).toHaveAttribute("lang", "sv")
  await expect(listening.getByText("Vi repar på lördag.", { exact: true })).toBeVisible()
  await chooseLocale(listening, "de")
  await listening.goto(link)
  await expect(listening.getByRole("heading", { name: english, exact: true })).toHaveAttribute("lang", "en")
  await expect(listening.getByText("Original: English", { exact: true })).toBeVisible()
})
