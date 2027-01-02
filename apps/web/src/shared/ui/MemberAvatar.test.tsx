import { expect, mock, test } from "bun:test"
import { registerDom } from "@test/dom"
import { avatarUrl } from "@csk-hub/shared/shared/avatar-url"
import { act, type ComponentProps } from "react"
import { createRoot } from "react-dom/client"
import { MemberAvatar } from "./MemberAvatar"

registerDom()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const picture = (id: string) => avatarUrl(window.location.origin, id, crypto.randomUUID())

function mount() {
  const container = document.body.appendChild(document.createElement("div"))
  const root = createRoot(container)
  return {
    container,
    render: (props: ComponentProps<typeof MemberAvatar>) => act(async () => root.render(<MemberAvatar {...props} />)),
    remount: async (props: ComponentProps<typeof MemberAvatar>) => {
      await act(async () => root.render(null))
      await act(async () => root.render(<MemberAvatar {...props} />))
    },
    async close() {
      await act(async () => root.unmount())
      container.remove()
    }
  }
}

const fallback = '[data-slot="avatar-fallback"]'

test("ordinary avatars put the exact native thumbnail in the document before load, on first mount and remount", async () => {
  const view = mount()
  const src = picture("ada")
  const loaded = mock((_available: boolean) => {})
  const props = { name: "Ada Lovelace", image: src, onAvailabilityChange: loaded }
  try {
    await view.render(props)
    const image = view.container.querySelector("img")
    expect(image?.getAttribute("src")).toBe(`${src}?size=small`)
    expect(image?.getAttribute("referrerpolicy")).toBe("no-referrer")
    expect(view.container.querySelector(fallback)).toBeNull()
    expect(loaded).toHaveBeenLastCalledWith(false)
    await act(async () => image?.dispatchEvent(new Event("load")))
    expect(loaded).toHaveBeenLastCalledWith(true)

    await view.remount({ ...props, small: true })
    expect(view.container.querySelector("img")?.getAttribute("src")).toBe(`${src}?size=small`)
    expect(view.container.querySelector(fallback)).toBeNull()
    expect(view.container.querySelectorAll("img")).toHaveLength(1)
  } finally {
    await view.close()
  }
})

test("a failed thumbnail falls back to initials and a changed identity starts clean", async () => {
  const view = mount()
  const src = picture("ada")
  const next = picture("bob")
  const loaded = mock((_available: boolean) => {})
  try {
    await view.render({ name: "Ada Lovelace", image: src, onAvailabilityChange: loaded })
    await act(async () => view.container.querySelector("img")?.dispatchEvent(new Event("error")))
    expect(view.container.querySelector(fallback)?.textContent).toBe("AL")
    expect(view.container.querySelector("img")).toBeNull()
    expect(loaded).toHaveBeenLastCalledWith(false)

    await view.render({ name: "Bob Jones", image: next, onAvailabilityChange: loaded })
    expect(view.container.querySelector("img")?.getAttribute("src")).toBe(`${next}?size=small`)
    expect(view.container.querySelector(fallback)).toBeNull()
    await view.render({ name: "Bob Jones", image: null, onAvailabilityChange: loaded })
    expect(view.container.querySelector(fallback)?.textContent).toBe("BJ")
    expect(view.container.querySelector("img")).toBeNull()
    expect(loaded).toHaveBeenLastCalledWith(false)

    await view.render({ name: "Bob Jones", image: "https://external.example/avatar.jpg" })
    expect(view.container.querySelector(fallback)?.textContent).toBe("BJ")
    expect(view.container.querySelector("img")).toBeNull()
  } finally {
    await view.close()
  }
})

test("large tiles use only full resolution; zoom keeps the thumbnail until the full image succeeds", async () => {
  const view = mount()
  const src = picture("ada")
  try {
    await view.render({ name: "Ada", image: src, large: true })
    expect(view.container.querySelectorAll("img")).toHaveLength(1)
    expect(view.container.querySelector("img")?.getAttribute("src")).toBe(src)
    await view.render({ name: "Ada", image: src, zoom: true })
    const thumbnail = view.container.querySelector<HTMLImageElement>("img:not([data-avatar-full])")
    const full = view.container.querySelector("img[data-avatar-full]")
    expect(thumbnail?.getAttribute("src")).toBe(`${src}?size=small`)
    expect(full?.getAttribute("src")).toBe(src)
    expect(full?.classList.contains("opacity-0")).toBe(true)
    await act(async () => full?.dispatchEvent(new Event("error")))
    expect(view.container.querySelector("img[data-avatar-full]")).toBeNull()
    expect(view.container.querySelector("img")).toBe(thumbnail)
    expect(view.container.querySelector(fallback)).toBeNull()
    await view.remount({ name: "Ada", image: src, zoom: true })
    const loadedFull = view.container.querySelector("img[data-avatar-full]")
    await act(async () => loadedFull?.dispatchEvent(new Event("load")))
    expect(loadedFull?.classList.contains("opacity-100")).toBe(true)
    expect(view.container.querySelector("img:not([data-avatar-full])")).not.toBeNull()
    const changed = picture("bob")
    await view.render({ name: "Bob", image: changed, zoom: true })
    const nextFull = view.container.querySelector("img[data-avatar-full]")
    expect(nextFull?.classList.contains("opacity-0")).toBe(true)
    expect(nextFull?.getAttribute("src")).toBe(changed)
    expect(view.container.querySelector(`img[src="${src}"]`)).toBeNull()
  } finally {
    await view.close()
  }
})
