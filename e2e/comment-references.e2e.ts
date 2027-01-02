import { randomUUID } from "node:crypto"
import { expect, type Locator, type Page } from "@playwright/test"
import { mentionToken } from "@csk-hub/shared/features/references"
import { discussionOn, publishPost, storeComment } from "./discussion-support"
import { E2E_ORIGIN, type E2EUser } from "./fixtures"
import { holdBack, signIn, sql } from "./support"
import { test as base } from "./user-fixtures"

const phone = { width: 390, height: 844 }

type References = {
  writer: E2EUser
  reader: E2EUser
  /** In none of the Groups, but mentioned. */
  outsider: E2EUser
  post: { id: string; title: string }
  event: { id: string; title: string }
  /** Only the writer can read it. */
  hidden: { id: string; title: string }
}

const test = base.extend<{ references: References }>({
  references: async ({ users }, use) => {
    const writer = await users.create("Discussion writer")
    const reader = await users.create("Discussion reader")
    const outsider = await users.create("Discussion outsider")
    const shared = await groupOf(writer, reader)
    const ownGroup = await groupOf(writer)
    const run = randomUUID().slice(0, 8)
    const post = await postFor(`Discussed post ${run}`, writer, shared)
    const hidden = await postFor(`Private post ${run}`, writer, ownGroup)
    const event = await eventFor(`Meeting ${run}`, shared)
    try {
      await use({ writer, reader, outsider, post, event, hidden })
    } finally {
      await sql("delete from event where id = $1", [event.id])
      await sql("delete from post where id in ($1, $2)", [post.id, hidden.id])
      await sql("delete from direct_membership where group_id in ($1, $2)", [shared, ownGroup])
      await sql('delete from "group" where id in ($1, $2)', [shared, ownGroup])
    }
  }
})

async function groupOf(...members: E2EUser[]) {
  const { rows } = await sql(`insert into "group" (name, type) values ($1, 'gig-group') returning id`, [
    `Discussion references ${randomUUID()}`
  ])
  const id = rows[0].id as string
  for (const member of members)
    await sql(
      `insert into direct_membership (user_id, group_id, start_date, voice) values ($1, $2, '2020-01-01', 'B2')`,
      [member.id, id]
    )
  return id
}

async function postFor(title: string, author: E2EUser, group: string) {
  const id = await publishPost(author.id, { title })
  await sql("insert into post_target (post_id, group_id) values ($1, $2)", [id, group])
  return { id, title }
}

async function eventFor(title: string, group: string) {
  const { rows } = await sql(
    `insert into event (title, type, status, participation_mode, audience_all, starts_at, ends_at)
     values ($1, 'Meeting', 'Published', 'None', false, now() + interval '1 day', now() + interval '2 days')
     returning id`,
    [title]
  )
  const id = rows[0].id as string
  await sql("insert into event_target (event_id, group_id) values ($1, $2)", [id, group])
  return { id, title }
}

/** Types a search at the end of the field and picks the match, which replaces the search. */
async function pick(page: Page, field: Locator, search: string, match: string) {
  await field.press("End")
  await field.pressSequentially(search)
  await page.getByRole("option", { name: new RegExp(match) }).click()
  await expect(field).not.toContainText(search)
}

test("a comment mentions members and links to pages, each picked and deleted as one", async ({ page, references }) => {
  const { writer, outsider, post, event, hidden } = references
  await signIn(page, writer)
  await page.goto(`/news/${post.id}`)
  const { input, composer, comment } = discussionOn(page)
  const mention = `@${outsider.username}`
  // The picked names show without waiting for the API to resolve them.
  const releaseNames = await holdBack(page, "/api/v1/references/resolve")
  try {
    await pick(page, input, `/events/${event.title}`, event.title)
    await expect(input).toContainText(event.title)
    // One press for the space after it, and one for the whole link.
    await input.press("Backspace")
    await input.press("Backspace")
    await expect(input).not.toContainText(event.title)

    await input.pressSequentially(`Hi @${outsider.name}`)
    const match = page.getByRole("option", { name: new RegExp(outsider.username) })
    await expect(match).toBeVisible()
    // Unlike a Message, a comment notifies nobody.
    await expect(page.getByText("Only members who can read this will be notified.")).toHaveCount(0)
    await match.click()
    await expect(input).toContainText(mention)
    await pick(page, input, `/events/${event.title}`, event.title)
    await pick(page, input, `/posts/${hidden.title}`, hidden.title)
    await expect(input).toContainText(hidden.title)
  } finally {
    releaseNames()
  }
  await composer.getByRole("button", { name: "Post comment" }).click()
  for (const name of [mention, event.title, hidden.title])
    await expect(comment("Hi").getByRole("link", { name })).toBeVisible()
})

test("editing a comment keeps its references", async ({ page, references }) => {
  const { writer, outsider, post, event } = references
  await storeComment(post.id, writer.id, `Hi ${mentionToken(outsider.id)} see ${E2E_ORIGIN}/events/${event.id}`)
  await signIn(page, writer)
  await page.goto(`/news/${post.id}`)
  const { section, comment, act, expectSaved } = discussionOn(page)
  await act(comment("Hi"), "Edit")
  const editor = section.getByRole("textbox", { name: "Edit comment" })
  await expect(editor).toContainText(event.title)
  await editor.press("End")
  await editor.pressSequentially(" tomorrow")
  await section.getByRole("button", { name: "Save" }).click()
  await expectSaved("tomorrow")
  await page.reload()
  await expect(comment("tomorrow").getByRole("link", { name: event.title })).toBeVisible()
  await expect(comment("tomorrow").getByRole("link", { name: `@${outsider.username}` })).toBeVisible()
})

test("a reader never sees the title of a Post they can't read", async ({ page, references }) => {
  const { writer, reader, outsider, post, event, hidden } = references
  const links = `${E2E_ORIGIN}/events/${event.id} ${E2E_ORIGIN}/news/${hidden.id}`
  await storeComment(post.id, writer.id, `Hi ${mentionToken(outsider.id)} ${links}`)
  await signIn(page, reader)
  const releaseNames = await holdBack(page, "/api/v1/references/resolve")
  await page.goto(`/news/${post.id}`)
  const shown = discussionOn(page).comment(writer.name)
  try {
    await expect(shown.getByRole("status")).toBeVisible()
    for (const secret of [hidden.title, hidden.id, outsider.id]) await expect(shown).not.toContainText(secret)
  } finally {
    releaseNames()
  }
  await expect(shown.getByRole("link", { name: "[Post]", exact: true })).toHaveAttribute("href", `/news/${hidden.id}`)
  await expect(shown).not.toContainText(hidden.title)
  await expect(shown.getByRole("link", { name: event.title })).toBeVisible()
  await expect(shown.getByRole("link", { name: `@${outsider.username}` })).toHaveAttribute(
    "href",
    `/members/${outsider.id}`
  )
})

test("links between a Post's and an Event's discussions lead back the way the member came", async ({
  page,
  references
}) => {
  const { writer, reader, post, event } = references
  await storeComment(post.id, writer.id, `See ${E2E_ORIGIN}/events/${event.id}`)
  await page.setViewportSize(phone)
  await signIn(page, reader)
  await page.goto(`/news/${post.id}`)
  const { section, input, send } = discussionOn(page)
  const back = page.getByRole("navigation", { name: "Breadcrumb" })

  await section.getByRole("link", { name: event.title }).click()
  await expect(page).toHaveURL(new RegExp(`/events/${event.id}$`))
  await page.getByRole("link", { name: "Discussion", exact: true }).click()
  await expect(input).toBeVisible()
  await send(`See /news/${post.id}`)
  await section.getByRole("link", { name: post.title }).click()
  await expect(page).toHaveURL(new RegExp(`/news/${post.id}$`))

  await back.getByRole("link", { name: "Events" }).click()
  await expect(page).toHaveURL(new RegExp(`/events/${event.id}/discussion$`))
  await back.getByRole("link", { name: "Event", exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/events/${event.id}$`))
  await back.getByRole("link", { name: "News" }).click()
  await expect(page).toHaveURL(new RegExp(`/news/${post.id}$`))
})

for (const kind of ["posts", "events"] as const)
  test(`a discussion on one of the ${kind} doesn't offer or link to its own page`, async ({ page, references }) => {
    const { writer, post, event } = references
    const { id, title } = kind === "posts" ? post : event
    const own = kind === "posts" ? `/news/${id}` : `/events/${id}`
    await signIn(page, writer)
    await page.goto(kind === "posts" ? own : `${own}/discussion`)
    const { input, comment, send } = discussionOn(page)
    await input.fill(`/${kind}/${title}`)
    await expect(page.getByText("No matches")).toBeVisible()
    await expect(page.getByRole("option")).toHaveCount(0)

    await send(`This page: ${own}`)
    await expect(comment("This page:")).toContainText(title)
    await expect(comment("This page:").getByRole("link")).toHaveCount(0)
  })
