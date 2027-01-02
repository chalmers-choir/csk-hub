import { expect, test } from "bun:test"
import { registerDom } from "@test/dom"
import { act, createContext, useContext } from "react"
import { createRoot } from "react-dom/client"
import { DetailFooter, DetailFooterSlot } from "./DetailFooter"

registerDom()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

test("the mobile footer renders outside the scroll pane while keeping its discussion context", async () => {
  const container = document.createElement("div")
  const footer = document.createElement("div")
  document.body.append(container, footer)
  const root = createRoot(container)
  const discussion = createContext("missing")
  function Composer() {
    return <button>{useContext(discussion)}</button>
  }
  const render = (mobile: boolean) => (
    <DetailFooterSlot.Provider value={mobile ? { target: footer } : null}>
      <discussion.Provider value="Reply to Liam">
        <DetailFooter>
          <Composer />
        </DetailFooter>
      </discussion.Provider>
    </DetailFooterSlot.Provider>
  )
  try {
    await act(async () => root.render(render(true)))
    expect(container.querySelector("button")).toBeNull()
    expect(footer.querySelector("button")?.textContent).toBe("Reply to Liam")
    await act(async () => root.render(render(false)))
    expect(footer.querySelector("button")).toBeNull()
    expect(container.querySelector("button")?.textContent).toBe("Reply to Liam")
  } finally {
    await act(async () => root.unmount())
    container.remove()
    footer.remove()
  }
})
