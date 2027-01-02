import { afterEach, beforeEach, expect, mock, test } from "bun:test"
import { registerDom } from "@test/dom"
import type { Editor } from "@tiptap/core"
import { Activity, act, type ReactNode } from "react"
import { createRoot } from "react-dom/client"

registerDom()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const navigate = mock((_options: unknown) => Promise.resolve())
const router = await import("@tanstack/react-router")
mock.module("@tanstack/react-router", () => ({ ...router, useNavigate: () => navigate }))
mock.module("@/core/i18n/translations", () => ({
  useTranslations: () => (key: string) => key,
  useFormatter: () => ({})
}))
// The real command runs; only the network below the generated client is replaced.
const startConversation = mock(async (_body: unknown) => Response.json({ conversationId: "group-1" }))
const { client } = await import("@csk-hub/api-client")
const original = client.getConfig()
beforeEach(() => {
  client.setConfig({
    baseUrl: "http://hub.test",
    fetch: Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => startConversation(await new Request(input, init).json()),
      { preconnect: fetch.preconnect }
    )
  })
})
afterEach(() => client.setConfig(original))

// Keep the real form and action state; replace only dialog presentation and member search.
function Container({ children }: { children?: ReactNode }) {
  return <div>{children}</div>
}
mock.module("@/shared/ui/base/dialog", () => ({
  Dialog: Container,
  DialogContent: Container,
  DialogHeader: Container,
  DialogTitle: Container,
  DialogDescription: Container,
  DialogTrigger: () => null,
  DialogClose: () => null
}))
mock.module("../MemberSelection", () => ({
  MemberSelection: ({ value }: { value: { id: string; name: string }[] }) => (
    <>
      {value.map((member) => (
        <input key={member.id} type="hidden" name="memberIds" value={member.id} />
      ))}
    </>
  )
}))
await import("../composer/MessageField")
const { StartConversationDialog: Dialog } = await import("./StartConversationDialog")
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query")

function StartConversationDialog(props: Parameters<typeof Dialog>[0]) {
  return (
    <QueryClientProvider client={queryClient}>
      <Dialog {...props} />
    </QueryClientProvider>
  )
}

let queryClient = new QueryClient()

beforeEach(() => {
  queryClient = new QueryClient()
  navigate.mockClear()
  startConversation.mockClear()
})

test("starting from a profile preselects that member in the shared first-message composer", async () => {
  const container = document.createElement("div")
  document.body.appendChild(container)
  const root = createRoot(container)
  try {
    await act(async () => {
      root.render(<StartConversationDialog initialMember={{ id: "member-1", name: "Ada" }} />)
    })
    const form = container.querySelector("form")
    const editor = (container.querySelector(".ProseMirror") as (HTMLElement & { editor?: Editor }) | null)?.editor
    if (!form || !editor) throw new Error("The direct composer did not mount")
    expect(container.querySelector('input[name="name"]')).toBeNull()
    await act(async () => {
      editor.commands.insertContent("Hello Ada")
    })
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(startConversation.mock.calls[0][0]).toMatchObject({ memberIds: ["member-1"], text: "Hello Ada" })
    expect(navigate).toHaveBeenCalledTimes(1)
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

test("returning to the inbox after creation does not reopen the conversation", async () => {
  const container = document.createElement("div")
  document.body.appendChild(container)
  const root = createRoot(container)
  const renderInbox = async (mode: "visible" | "hidden") => {
    await act(async () => {
      root.render(
        <Activity mode={mode}>
          <StartConversationDialog initialMember={{ id: "member-1", name: "Ada" }} />
        </Activity>
      )
    })
  }
  try {
    await renderInbox("visible")
    const form = container.querySelector("form")
    const editor = (container.querySelector(".ProseMirror") as (HTMLElement & { editor?: Editor }) | null)?.editor
    if (!form || !editor) throw new Error("The creation form did not mount")
    await act(async () => {
      editor.commands.insertContent("Hello Ada")
    })
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(startConversation).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenLastCalledWith({
      to: "/messages/$conversationId",
      params: { conversationId: "group-1" }
    })

    // React restores effects when an Activity boundary shows the inbox again.
    await renderInbox("hidden")
    await renderInbox("visible")
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(startConversation).toHaveBeenCalledTimes(1)
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})
