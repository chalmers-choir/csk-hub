import { randomUUID } from "node:crypto"
import { expect, type Locator, type Page } from "@playwright/test"
import { sql } from "./support"

export type Parent = { kind: "posts" | "events"; id: string }

/** A published Post that its author can read, and others only once it has a target. */
export async function publishPost(authorId: string, post: { title?: string; paragraphs?: string[] } = {}) {
  const { title = randomUUID(), paragraphs = [] } = post
  const content = paragraphs.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] }))
  const { rows } = await sql(
    `with inserted as (insert into post (original_locale, author_id, audience_all, status, published_at, first_published_at)
     values ('en', $3, false, 'Published', now(), now()) returning id)
     insert into post_content (post_id, locale, title, body) select id, 'en', $1, $2::jsonb from inserted returning post_id as id`,
    [title, JSON.stringify({ type: "doc", content }), authorId]
  )
  return rows[0].id as string
}

export async function storeComment(postId: string, authorId: string, text: string, replyTo?: string) {
  const { rows } = await sql(
    "insert into comment (post_id, author_id, text, parent_comment_id) values ($1, $2, $3, $4) returning id",
    [postId, authorId, text, replyTo ?? null]
  )
  return rows[0].id as string
}

/** The discussion on screen, found as a member finds it. */
export function discussionOn(page: Page) {
  const section = page.getByRole("region", { name: "Comments" })
  const composer = page.getByRole("form", { name: "Comment composer" })
  const input = composer.getByRole("textbox")
  const comment = (text: string) => section.getByRole("article").filter({ hasText: text })
  const actionsOf = (shown: Locator) => shown.getByRole("button", { name: "Comment actions" })

  async function send(text: string) {
    await input.fill(text)
    await composer.getByRole("button", { name: /^Post (comment|reply)$/ }).click()
  }
  /** A comment offers its actions once it is saved. */
  async function expectSaved(text: string) {
    await expect(actionsOf(comment(text))).toBeEnabled()
    await expect(comment(text)).toHaveCount(1)
  }
  async function openActions(shown: Locator) {
    await expect(actionsOf(shown)).toBeEnabled()
    await actionsOf(shown).press("Enter")
    return page.getByRole("dialog", { name: "Comment actions" })
  }
  async function act(shown: Locator, action: string) {
    await (await openActions(shown)).getByRole("button", { name: action, exact: true }).click()
  }
  async function reactToPost(emoji: string) {
    await section.getByRole("button", { name: "React", exact: true }).click()
    await page.getByRole("dialog", { name: "React" }).getByRole("button", { name: emoji, exact: true }).click()
  }
  return { section, composer, input, comment, actionsOf, send, expectSaved, openActions, act, reactToPost }
}

const pathOf = ({ kind, id }: Parent) => `/api/v1/discussions/${kind}/${id}/`
type Method = "POST" | "PUT" | "PATCH" | "DELETE"

/** Holds back a discussion's writes until the returned function is called. Later ones go straight through. */
export async function holdWrites(page: Page, method: Method, parent: Parent) {
  const released = Promise.withResolvers<void>()
  await page.route(
    (url) => url.pathname.startsWith(pathOf(parent)),
    async (route) => {
      if (route.request().method() === method) await released.promise
      await route.fallback()
    }
  )
  return released.resolve
}

/**
 * Fails a discussion's writes until the returned function is called, or only the first with `once`. With
 * `afterSaving`, the API saves the write and only its answer is lost. Call it before `holdWrites`, as the
 * route added last runs first.
 */
export async function failWrites(
  page: Page,
  method: Method,
  parent: Parent,
  { once = false, afterSaving = false } = {}
) {
  let failing = true
  await page.route(
    (url) => url.pathname.startsWith(pathOf(parent)),
    async (route) => {
      if (!failing || route.request().method() !== method) return route.fallback()
      if (once) failing = false
      if (afterSaving) await route.fetch()
      await route.fulfill({ status: 502, json: {} })
    }
  )
  return () => {
    failing = false
  }
}

/** Counts the answers to a discussion's writes from now on, to wait for them before a reload. */
export function countAnswers(page: Page, method: Method, parent: Parent) {
  let answers = 0
  page.on("response", (response) => {
    const { pathname } = new URL(response.url())
    if (response.request().method() === method && pathname.startsWith(pathOf(parent))) answers++
  })
  return () => answers
}
