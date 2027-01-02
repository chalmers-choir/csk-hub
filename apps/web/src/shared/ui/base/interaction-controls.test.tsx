import { expect, mock, test } from "bun:test"
import { registerDom } from "@test/dom"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "./accordion"
import { Button } from "./button"
import { Checkbox } from "./checkbox"
import { RadioGroup, RadioGroupItem } from "./radio-group"
import { Switch } from "./switch"
import { Toggle } from "./toggle"

registerDom()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

test("selection motion retains the normal checked, pressed and disabled states", async () => {
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  const disabled = mock(() => {})
  const element = (selector: string) => {
    const found = host.querySelector<HTMLElement>(selector)
    if (!found) throw new Error(`Missing control ${selector}`)
    return found
  }
  const click = (selector: string) => act(async () => element(selector).click())
  try {
    await act(async () =>
      root.render(
        <>
          <Checkbox id="check" defaultChecked aria-label="Check" />
          <RadioGroup defaultValue="one" aria-label="Choose">
            <RadioGroupItem id="one" value="one" aria-label="One" />
            <RadioGroupItem id="two" value="two" aria-label="Two" />
          </RadioGroup>
          <Switch id="switch" aria-label="Switch" />
          <Toggle id="toggle" aria-label="Toggle" />
          <Button id="disabled" disabled onClick={disabled}>
            Disabled
          </Button>
        </>
      )
    )
    expect(element('[data-slot="checkbox"]').getAttribute("aria-checked")).toBe("true")
    expect(element('[data-slot="checkbox-indicator"]').hasAttribute("data-starting-style")).toBe(false)
    expect(element('[role="radio"][aria-label="One"]').getAttribute("aria-checked")).toBe("true")
    expect(element('[data-slot="radio-group-indicator"]').hasAttribute("data-starting-style")).toBe(false)

    await click('[data-slot="checkbox"]')
    expect(element('[data-slot="checkbox"]').getAttribute("aria-checked")).toBe("false")
    await click('[data-slot="checkbox"]')
    expect(element('[data-slot="checkbox"]').getAttribute("aria-checked")).toBe("true")
    await click('[role="radio"][aria-label="Two"]')
    expect(element('[role="radio"][aria-label="One"]').getAttribute("aria-checked")).toBe("false")
    expect(element('[role="radio"][aria-label="Two"]').getAttribute("aria-checked")).toBe("true")
    await click('[data-slot="switch"]')
    expect(element('[data-slot="switch"]').getAttribute("aria-checked")).toBe("true")
    expect(element('[data-slot="switch-thumb"]').hasAttribute("data-checked")).toBe(true)
    await click('[data-slot="toggle"]')
    expect(element('[data-slot="toggle"]').getAttribute("aria-pressed")).toBe("true")
    await click("#disabled")
    expect(disabled).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
})

test("the accordion retains a single chevron while its accessible expanded state changes", async () => {
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  try {
    await act(async () =>
      root.render(
        <Accordion>
          <AccordionItem value="details">
            <AccordionTrigger>Details</AccordionTrigger>
            <AccordionContent>More information</AccordionContent>
          </AccordionItem>
        </Accordion>
      )
    )
    const trigger = host.querySelector<HTMLButtonElement>('[data-slot="accordion-trigger"]')
    const chevron = trigger?.querySelector('[data-slot="accordion-trigger-icon"]')
    expect(trigger?.getAttribute("aria-expanded")).toBe("false")
    expect(chevron).not.toBeNull()
    await act(async () => trigger?.click())
    expect(trigger?.getAttribute("aria-expanded")).toBe("true")
    expect(trigger?.querySelectorAll('[data-slot="accordion-trigger-icon"]')).toHaveLength(1)
    expect(trigger?.querySelector('[data-slot="accordion-trigger-icon"]')).toBe(chevron)
    expect(host.querySelector('[data-slot="accordion-content"]')?.textContent).toBe("More information")
    await act(async () => trigger?.click())
    expect(trigger?.getAttribute("aria-expanded")).toBe("false")
    expect(trigger?.querySelector('[data-slot="accordion-trigger-icon"]')).toBe(chevron)
  } finally {
    await act(async () => root.unmount())
    host.remove()
  }
})
