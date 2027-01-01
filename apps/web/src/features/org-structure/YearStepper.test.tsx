import { linkOptions } from "@tanstack/react-router"
import { expect, mock, test } from "bun:test"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nProvider } from "@/core/i18n/I18nProvider"
import { getMessages } from "@/core/i18n/messages"

const router = await import("@tanstack/react-router")
mock.module("@tanstack/react-router", () => ({
  ...router,
  Link: ({ search, children, ...props }: { search: { year: number }; children: ReactNode; "aria-label": string }) => (
    <a aria-label={props["aria-label"]} href={`/${search.year}`}>
      {children}
    </a>
  )
}))
const { YearStepper } = await import("./YearStepper")

/** Where the arrows lead, oldest first. */
function stepsFrom(year: number) {
  const html = renderToStaticMarkup(
    <I18nProvider initial={{ locale: "en", messages: getMessages("en") }}>
      <YearStepper
        year={year}
        years={[2010, 2024, 2025, 2026, 2027]}
        today="2027-01-01"
        link={(to) => linkOptions({ to: "/admin/board", search: { year: to } })}
      />
    </I18nProvider>
  )
  return [...html.matchAll(/href="\/(\d+)"/g)].map(([, to]) => Number(to))
}

test("the arrows step over the years that nothing is recorded in, and stop at the ends", () => {
  expect(stepsFrom(2025)).toEqual([2024, 2026])
  expect(stepsFrom(2024)).toEqual([2010, 2025])
  expect(stepsFrom(2010)).toEqual([2024])
  expect(stepsFrom(2027)).toEqual([2026])
})
