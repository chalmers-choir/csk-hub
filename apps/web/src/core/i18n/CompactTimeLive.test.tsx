import { expect, setSystemTime, test } from "bun:test"
import { getMessages } from "./messages"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { registerDom } from "@test/dom"
import { CompactTime } from "./CompactTime"
import { I18nProvider } from "./I18nProvider"

registerDom()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

test("a time on screen moves on without a refresh when the page is shown again", async () => {
  const date = new Date("2027-01-08T12:00:00.000Z")
  const container = document.createElement("div")
  const root = createRoot(container)
  setSystemTime(date)
  try {
    await act(async () => {
      root.render(
        <I18nProvider initial={{ locale: "en", messages: getMessages("en") }}>
          <CompactTime date={date} />
        </I18nProvider>
      )
    })
    expect(container.textContent).toBe("Just now")
    setSystemTime(new Date("2027-01-08T12:08:00.000Z"))
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")))
    expect(container.textContent).toBe("8m")
  } finally {
    await act(async () => root.unmount())
    setSystemTime()
  }
})
