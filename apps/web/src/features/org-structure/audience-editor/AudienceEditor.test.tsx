import { GroupType } from "@csk-hub/shared/core/org-structure"
import { ACTIVE_ONLY, EVERY_STATUS } from "@csk-hub/shared/shared/visibility"
import { afterEach, expect, test } from "bun:test"
import { registerDom } from "@test/dom"
import { MotionGlobalConfig } from "motion/react"
import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { I18nProvider } from "@/core/i18n/I18nProvider"
import { getMessages } from "@/core/i18n/messages"
import { AudienceEditor } from "./AudienceEditor"

registerDom()
MotionGlobalConfig.skipAnimations = true
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Value = Parameters<typeof AudienceEditor>[0]["value"]
let root: Root | undefined
let current: Value

afterEach(async () => {
  await act(async () => root?.unmount())
  document.body.replaceChildren()
})

async function open(initial: Value) {
  function Form() {
    const [value, setValue] = useState(initial)
    current = value
    return <AudienceEditor value={value} onChange={setValue} groups={[]} pastGroupTypes={[GroupType.Board]} />
  }
  const container = document.body.appendChild(document.createElement("div"))
  root = createRoot(container)
  await act(async () =>
    root?.render(
      <I18nProvider initial={{ locale: "en", messages: getMessages("en") }}>
        <Form />
      </I18nProvider>
    )
  )
}

async function choose(name: string) {
  const label = [...document.querySelectorAll("label")].find(({ textContent }) => textContent === name)
  if (!label) throw new Error(`Missing label ${name}`)
  await act(async () => label.click())
}

test("pateter start with every membership status, and another choice gets back what it had", async () => {
  await open({ kind: "all", targets: [], membership: ACTIVE_ONLY })
  await choose("Pateter")
  expect(current).toMatchObject({ kind: "pateter", membership: EVERY_STATUS })
  await choose("CSK")
  expect(current).toMatchObject({ kind: "all", membership: ACTIVE_ONLY })
})

test("statuses chosen for pateter by hand are kept", async () => {
  await open({ kind: "pateter", targets: [], membership: ACTIVE_ONLY })
  expect(current.membership).toEqual(ACTIVE_ONLY)
  await choose("CSK")
  expect(current.membership).toEqual(ACTIVE_ONLY)
})
