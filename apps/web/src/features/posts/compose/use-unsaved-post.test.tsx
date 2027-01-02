import { ACTIVE_ONLY, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { registerDom } from "@test/dom"
import { pageRouter } from "@test/router"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { sessionQuery } from "@/core/auth/session"
import type { RichTextDocument } from "@/features/rich-text"
import { useUnsavedPost } from "./use-unsaved-post"

registerDom()
// React only runs effects under `act` when it is told it is in a test.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Unsaved = ReturnType<typeof useUnsavedPost>

const SAVED = {
  title: "Höstkonsert",
  body: paragraph("Vi sjunger lördag."),
  originalLocale: "sv" as const,
  translations: []
}

function paragraph(text: string): RichTextDocument {
  return { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }
}

let root: Root | undefined
let unsaved: Unsaved

function Form({ version }: { version: string }) {
  unsaved = useUnsavedPost({ slot: "post-1", version, initial: SAVED })
  return null
}

/** Opens the form the way a page load does; opening it again is a reload. */
async function open(version = "v1") {
  await leave()
  const container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  const client = new QueryClient()
  await client.query({
    queryKey: sessionQuery.queryKey,
    queryFn: async () => ({ user: { id: "member" } })
  })
  const page = pageRouter(() => <Form version={version} />)
  await act(async () => {
    await page.router.load()
    root?.render(<QueryClientProvider client={client}>{page.element}</QueryClientProvider>)
  })
}

async function leave() {
  await act(async () => root?.unmount())
  root = undefined
}

function leavingIsWarned() {
  const event = new window.Event("beforeunload", { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

beforeEach(() => window.sessionStorage.clear())
afterEach(() => leave())

describe("keeping unsaved changes to a Post", () => {
  test("a reload restores what was typed, both fields", async () => {
    await open()
    expect(unsaved.restored).toBeNull()

    unsaved.changeBody(paragraph("Vi sjunger söndag."))
    await open()

    expect(unsaved.restored).toEqual({ ...SAVED, body: paragraph("Vi sjunger söndag.") })
  })

  test("a reload keeps all translations and the original locale", async () => {
    await open()
    const variants = [{ locale: "en" as const, title: "Autumn concert", body: paragraph("We sing Saturday.") }]
    unsaved.changeLanguages("sv", variants)
    await open()
    expect(unsaved.restored).toMatchObject({ originalLocale: "sv", translations: variants })
  })

  test("publisher and audience choices survive a failed save and reload alongside content", async () => {
    await open()
    unsaved.changeAddress({
      publisherGroupId: "board",
      audienceMembership: ACTIVE_ONLY,
      visibility: NOBODY_ELSE,
      audienceAll: false,
      targets: [
        {
          groupId: "11111111-1111-4111-8111-111111111111",
          voiceCapability: null,
          pastGroupType: null,
          includesSitting: false
        },
        { groupId: null, voiceCapability: null, pastGroupType: null, includesSitting: false }
      ]
    })
    unsaved.changeTitle("Group notice")
    unsaved.saving()
    unsaved.saveFailed()
    await open()
    expect(unsaved.restored).toEqual({
      ...SAVED,
      title: "Group notice",
      publisherGroupId: "board",
      audienceMembership: ACTIVE_ONLY,
      visibility: NOBODY_ELSE,
      audienceAll: false,
      targets: [
        {
          groupId: "11111111-1111-4111-8111-111111111111",
          voiceCapability: null,
          pastGroupType: null,
          includesSitting: false
        },
        { groupId: null, voiceCapability: null, pastGroupType: null, includesSitting: false }
      ]
    })
  })

  test("a copy whose targets can't be read asks for an audience again, instead of reaching everyone", async () => {
    await open()
    const unreadable = [{ groupId: "not an id", voiceCapability: null, pastGroupType: null, includesSitting: false }]
    unsaved.changeAddress({
      publisherGroupId: null,
      audienceAll: true,
      audienceMembership: ACTIVE_ONLY,
      visibility: NOBODY_ELSE,
      targets: unreadable
    })
    await open()
    expect(unsaved.restored).toMatchObject({ audienceAll: false })
    expect(unsaved.restored?.targets).toBeUndefined()
  })

  test("warns before leaving only while there are unsaved changes", async () => {
    await open()
    expect(leavingIsWarned()).toBe(false)

    unsaved.changeTitle("Höstkonsert, nytt datum")
    expect(leavingIsWarned()).toBe(true)

    unsaved.saving()
    expect(leavingIsWarned()).toBe(false)
  })

  test("a successful save drops the copy", async () => {
    await open()
    unsaved.changeTitle("Sparad")
    unsaved.saving()
    await open()

    expect(unsaved.restored).toBeNull()
  })

  test("a failed save keeps the copy for the next attempt", async () => {
    await open()
    unsaved.changeTitle("Inte sparad")
    unsaved.saving()
    unsaved.saveFailed()
    await open()

    expect(unsaved.restored?.title).toBe("Inte sparad")
  })

  test("a copy of an older version of the Post is thrown away, not laid over the new one", async () => {
    await open("v1")
    unsaved.changeTitle("Gammal ändring")
    await open("v2")

    expect(unsaved.restored).toBeNull()
    await open("v1")
    expect(unsaved.restored).toBeNull()
  })

  test("discarding the restored changes goes back to the saved Post for good", async () => {
    await open()
    unsaved.changeTitle("Ångrad")
    await open()

    await act(async () => unsaved.discard())

    expect(unsaved.restored).toBeNull()
    expect(leavingIsWarned()).toBe(false)
    await open()
    expect(unsaved.restored).toBeNull()
  })
})
