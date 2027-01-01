import { afterEach, expect, mock, test } from "bun:test"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { registerDom } from "@test/dom"
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { I18nProvider } from "@/core/i18n/I18nProvider"
import { getMessages } from "@/core/i18n/messages"
import type { ConfirmDialogProps } from "@/shared/ui/ConfirmDialog"

// Base UI opens the dialog in a portal, which the test DOM does not render.
let dialog: ConfirmDialogProps
mock.module("@/shared/ui/ConfirmDialog", () => ({
  ConfirmDialog: (props: ConfirmDialogProps) => {
    dialog = props
    return null
  }
}))

const { ConfirmPostCommand } = await import("./ConfirmPostCommand")

registerDom()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | undefined
let container: HTMLDivElement | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
  container?.remove()
})

test("confirms the revision shown when the dialog opened, even after a live refresh", async () => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  const confirmed: number[] = []
  const mutation = {
    mutationFn: async ({ revision }: { revision: number }) => {
      confirmed.push(revision)
    }
  }
  const queryClient = new QueryClient()
  const render = async (revision: number) =>
    act(async () =>
      root?.render(
        <QueryClientProvider client={queryClient}>
          <I18nProvider initial={{ locale: "en", messages: getMessages("en") }}>
            <ConfirmPostCommand command="discard" revision={revision} mutation={mutation} onDone={async () => {}} />
          </I18nProvider>
        </QueryClientProvider>
      )
    )

  await render(5)
  await act(async () => dialog.onOpenChange(true))
  expect(dialog.open).toBe(true)
  await render(6)
  await act(async () => dialog.onConfirm())

  expect(confirmed).toEqual([5])
})
