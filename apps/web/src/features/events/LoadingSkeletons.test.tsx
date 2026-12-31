import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { EventCalendarListSkeleton } from "./calendar/EventCalendarList"
import { NextEventCardSkeleton } from "./calendar/NextEvents"
import { FormSkeleton } from "./ui/editor/NewEventScreen"

test("event calendar placeholders reserve the same day column without exposing controls", () => {
  for (const managed of [false, true]) {
    const markup = renderToStaticMarkup(<EventCalendarListSkeleton managed={managed} />)
    expect(markup).toContain("sm:grid-cols-[3.25rem_minmax(0,1fr)]")
    expect(markup).toContain('aria-hidden="true"')
    expect(markup).not.toContain("<button")
    expect(markup).not.toContain("<a ")
  }
})

test("event form placeholders include its sections but never render editable fields", () => {
  for (const creating of [false, true]) {
    const markup = renderToStaticMarkup(<FormSkeleton creating={creating} />)
    expect(markup.match(/data-slot="card"/g)).toHaveLength(2)
    expect(markup).toContain('aria-hidden="true"')
    expect(markup).not.toContain("<input")
    expect(markup).not.toContain("<button")
  }
})

test("the next-event placeholder is a compact, noninteractive Home widget", () => {
  const markup = renderToStaticMarkup(<NextEventCardSkeleton className="md:col-span-2" />)
  expect(markup).toContain("md:col-span-2")
  expect(markup).toContain('aria-hidden="true"')
  expect(markup).not.toContain("<a ")
})
