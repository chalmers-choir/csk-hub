import { afterEach, beforeEach, expect, mock, test } from "bun:test"
import { registerDom } from "@test/dom"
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
const startConversation = mock(async (_body: unknown) =>
  Response.json({ conversationId: "group-1", createdEmpty: true })
)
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
const { StartConversationDialog: Dialog } = await import("./StartConversationDialog")
const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query")
const { inboxQuery, conversationQuery } = await import("../queries")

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
  queryClient.setQueryData(inboxQuery.queryKey, [])
  navigate.mockClear()
  startConversation.mockClear()
})

test("starting from a profile preselects that member in the shared recipient picker", async () => {
  const container = document.createElement("div")
  document.body.appendChild(container)
  const root = createRoot(container)
  try {
    await act(async () => {
      root.render(<StartConversationDialog initialMember={{ id: "member-1", name: "Ada" }} />)
    })
    const form = container.querySelector("form")
    if (!form) throw new Error("The creation form did not mount")
    expect(container.querySelector('input[name="name"]')).toBeNull()
    expect(container.querySelector(".ProseMirror")).toBeNull()
    expect(form.querySelector('button[type="submit"]')?.textContent).toBe("startAction")
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(startConversation.mock.calls[0][0]).toMatchObject({ memberIds: ["member-1"] })
    expect(startConversation.mock.calls[0][0]).not.toHaveProperty("text")
    expect(navigate).toHaveBeenCalledTimes(1)
  } finally {
    await act(async () => root.unmount())
    container.remove()
  }
})

test("an existing selected conversation opens without a start command", async () => {
  queryClient.setQueryData(inboxQuery.queryKey, [
    {
      kind: "direct",
      id: "direct-1",
      otherMemberProfileId: "member-1",
      otherMemberName: "Ada",
      otherMemberImage: null,
      preview: "Hi",
      sentAt: new Date(),
      unreadCount: 0,
      canSend: true
    }
  ])
  queryClient.setQueryData(conversationQuery("direct-1").queryKey, {
    pages: [
      {
        kind: "direct",
        conversationId: "direct-1",
        otherMemberName: "Ada",
        otherMemberIsFormer: false,
        otherMemberProfileId: "member-1",
        otherMemberImage: null,
        canSend: true,
        members: [],
        receipts: [],
        messages: [],
        hasOlder: false,
        nextBeforeSequence: undefined,
        newestSequence: 0,
        readToken: undefined
      }
    ],
    pageParams: [undefined]
  })
  const container = document.createElement("div")
  document.body.appendChild(container)
  const root = createRoot(container)
  try {
    await act(async () => {
      root.render(<StartConversationDialog initialMember={{ id: "member-1", name: "Ada" }} />)
    })
    const form = container.querySelector("form")
    if (!form) throw new Error("Missing form")
    expect(form.querySelector('button[type="submit"]')?.textContent).toBe("openConversation")
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
    })
    expect(startConversation).not.toHaveBeenCalled()
    expect(navigate).toHaveBeenCalledWith({ to: "/messages/$conversationId", params: { conversationId: "direct-1" } })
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
    if (!form) throw new Error("The creation form did not mount")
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
