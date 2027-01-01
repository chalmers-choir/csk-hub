import { ACTIVE_ONLY } from "@csk-hub/shared/shared/visibility"
import { afterEach, expect, mock, test } from "bun:test"
import { registerDom } from "@test/dom"
import { MotionGlobalConfig } from "motion/react"
import { act, cloneElement, createContext, type ReactElement, type ReactNode, useContext, useState } from "react"
import { createPortal } from "react-dom"
import { createRoot, type Root } from "react-dom/client"
import { I18nProvider } from "@/core/i18n/I18nProvider"
import { getMessages } from "@/core/i18n/messages"
import { usePublisherChoices, type PostAddress, type PostComposeOptions, type ComposeGroup } from "./post-address"

// Happy DOM cannot drive Base UI's dialog. The stand-in keeps what matters here: the content
// renders in a portal outside the form, and only while open.
type DialogState = { open: boolean; onOpenChange: (open: boolean) => void }
const DialogContext = createContext<DialogState>({ open: false, onOpenChange: () => {} })
const dialog = await import("@/shared/ui/base/dialog")
mock.module("@/shared/ui/base/dialog", () => ({
  ...dialog,
  Dialog: ({ children, ...state }: DialogState & { children: ReactNode }) => (
    <DialogContext value={state}>{children}</DialogContext>
  ),
  DialogTrigger: (props: object) => {
    const { onOpenChange } = useContext(DialogContext)
    return <button {...props} onClick={() => onOpenChange(true)} />
  },
  DialogContent: ({ children }: { children: ReactNode }) =>
    useContext(DialogContext).open ? createPortal(<div role="dialog">{children}</div>, document.body) : null,
  DialogHeader: ({ children }: { children: ReactNode }) => children,
  DialogDescription: ({ children }: { children: ReactNode }) => children,
  DialogTitle: ({ children }: { children: ReactNode }) => children,
  DialogClose: ({ render, children }: { render: ReactElement<object>; children: ReactNode }) => {
    const { onOpenChange } = useContext(DialogContext)
    return cloneElement(render, { onClick: () => onOpenChange(false) } as object, children)
  }
}))
const { PostAddressFields } = await import("./PostAddressFields")

registerDom()
// Happy DOM rejects the Web Animations Motion cancels on unmount.
MotionGlobalConfig.skipAnimations = true
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const choir = { type: "section" as const, id: "choir", name: "Kammarkören", active: true, organisationYear: null }
const options = {
  groups: [choir],
  publishers: [choir],
  pastGroupTypes: [],
  audiencesByPublisher: { "": [choir.id], [choir.id]: [choir.id] }
} as PostComposeOptions

let root: Root | undefined
let container: HTMLDivElement | undefined

afterEach(async () => {
  await act(async () => root?.unmount())
  container?.remove()
})

const button = (name: string) => {
  const found = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes(name))
  if (!found) throw new Error(`Missing button ${name}`)
  return found
}
const click = (element: Element) => act(async () => (element as HTMLElement).click())
const label = (name: string) => {
  const found = [...document.querySelectorAll("label")].find((l) => l.textContent === name)
  if (!found) throw new Error(`Missing label ${name}`)
  return found
}

const UNADDRESSED: PostAddress = {
  publisherGroupId: choir.id,
  audienceMembership: ACTIVE_ONLY,
  audienceAll: false,
  includeFormer: false,
  targets: []
}

/** Holds the address as the Post form does. */
function Address({ changes, initial }: { changes: PostAddress[]; initial: PostAddress }) {
  const [address, setAddress] = useState(initial)
  return (
    <PostAddressFields
      value={address}
      options={options}
      identityFixed={false}
      onChange={(next) => {
        changes.push(next)
        setAddress(next)
      }}
    />
  )
}

/** The addresses the form is given, in order. */
async function open(initial = UNADDRESSED) {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  const changes: PostAddress[] = []
  await act(async () =>
    root?.render(
      <I18nProvider initial={{ locale: "en", messages: getMessages("en") }}>
        <Address changes={changes} initial={initial} />
      </I18nProvider>
    )
  )
  return changes
}

test("the address changes only once the dialog applies it", async () => {
  const changes = await open()
  expect(button("Edit").textContent).toContain("Choose an audience")
  expect(container?.querySelector("dd")?.textContent).toBe(choir.name)
  expect(button("Edit").textContent).not.toContain(choir.name)
  await click(button("Edit"))
  expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("Publish as")
  await click(label("CSK"))
  await click(button("Cancel"))
  expect(changes).toEqual([])
  expect(button("Edit").textContent).toContain("Choose an audience")

  await click(button("Edit"))
  await click(label("CSK"))
  await click(button("Done"))
  expect(changes).toEqual([{ ...UNADDRESSED, audienceAll: true }])

  expect(button("Edit").textContent).not.toContain("Former")
})

test("preferences apply separately from the chosen targets and require passive between active and former", async () => {
  const targets = [
    {
      groupId: choir.id,
      voiceFamily: null,
      voiceCapability: "B2" as const,
      pastGroupType: null,
      includesSitting: false
    }
  ]
  const changes = await open({ ...UNADDRESSED, targets })
  await click(button("Preferences"))
  await click(label("Former"))
  await click(label("Passive"))
  expect(button("Done").disabled).toBe(true)
  await click(label("Passive"))
  expect(button("Done").disabled).toBe(false)
  await click(button("Done"))
  expect(changes.at(-1)).toMatchObject({
    targets,
    audienceMembership: ACTIVE_ONLY,
    visibility: { active: true, passive: true, former: true }
  })
  await click(button("Edit"))
  expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain("Visibility")
  await click(button("Cancel"))
})

test("the audience has the same membership choice, and needs at least one status", async () => {
  const changes = await open({ ...UNADDRESSED, audienceAll: true })
  await click(button("Edit"))
  await click(label("Former"))
  expect(button("Done").disabled).toBe(true)
  await click(label("Active"))
  expect(button("Done").disabled).toBe(false)
  await click(label("Former"))
  expect(button("Done").disabled).toBe(true)
  await click(label("Passive"))
  await click(button("Done"))
  expect(changes.at(-1)?.audienceMembership).toEqual({ active: false, passive: true, former: false })
  expect(button("Edit").textContent).toContain("Passive")
})

test("an earlier Post keeps its readers until its audience is edited, which starts from who it reached", async () => {
  const targets = [
    { groupId: choir.id, voiceFamily: null, voiceCapability: null, pastGroupType: null, includesSitting: false }
  ]
  const earlier = { ...UNADDRESSED, audienceMembership: undefined, audienceAll: true, includeFormer: true, targets }
  const changes = await open(earlier)
  await click(button("Edit"))
  await click(button("Done"))
  expect(changes.at(-1)).toEqual({
    ...earlier,
    audienceMembership: { active: true, passive: true, former: true },
    visibility: { csk: true, choirs: [], active: true, passive: true, former: true },
    audienceAll: false,
    includeFormer: false
  })
})

test("clearing the last target never addresses everyone", async () => {
  const targets = [
    { groupId: choir.id, voiceFamily: null, voiceCapability: null, pastGroupType: null, includesSitting: false }
  ]
  const changes = await open({ ...UNADDRESSED, targets })
  await click(button("Edit"))
  await click(label(choir.name))
  expect(button("Done").disabled).toBe(true)
  await click(button("Cancel"))
  expect(changes).toEqual([])
})

test("a combination must be replaced by one of the choices", async () => {
  const targets = [
    {
      groupId: choir.id,
      voiceFamily: null,
      voiceCapability: "B2" as const,
      pastGroupType: null,
      includesSitting: false
    }
  ]
  const changes = await open({ ...UNADDRESSED, targets })
  await click(button("Edit"))
  expect(button("Done").disabled).toBe(true)
  await click(label("Section"))
  await click(label(choir.name))
  await click(button("Done"))
  expect(changes.at(-1)?.targets).toEqual([
    { groupId: choir.id, voiceFamily: null, voiceCapability: null, pastGroupType: null, includesSitting: false }
  ])
})

test("publishers start with the personal identity and Board, then follow the group headings", async () => {
  const types: ComposeGroup["type"][] = [
    "section",
    "gig-group",
    "archives",
    "web-team",
    "parents-meeting",
    "board",
    "social-committee",
    "other"
  ]
  const publishers = types.map((type) => ({ id: type, type, name: type, active: true, organisationYear: null }))
  function Choices() {
    const choices = usePublisherChoices()({ ...options, publishers })
    return (
      <>
        {choices.map(({ id, heading }) => (
          <span key={id} data-heading={heading}>
            {id}
          </span>
        ))}
      </>
    )
  }
  container = document.createElement("div")
  root = createRoot(container)
  await act(async () =>
    root?.render(
      <I18nProvider initial={{ locale: "sv", messages: getMessages("sv") }}>
        <Choices />
      </I18nProvider>
    )
  )
  expect([...container.querySelectorAll("span")].map((el) => [el.textContent, el.dataset.heading])).toEqual([
    ["personal", undefined],
    ["board", undefined],
    ["web-team", "Mästerier"],
    ["social-committee", "Mästerier"],
    ["archives", "Kommittéer"],
    ["section", "Stämgrupper"],
    ["gig-group", "Giggrupper"],
    ["other", "Övriga grupper"]
  ])
})
