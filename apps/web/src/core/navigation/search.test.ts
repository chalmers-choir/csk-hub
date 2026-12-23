import { expect, test } from "bun:test"
import { z } from "zod"
import { firstSearchParam, searchParam } from "./search"

const search = z.object({
  year: searchParam(z.string()),
  page: searchParam(z.string().transform(Number).pipe(z.int().positive())),
  query: firstSearchParam(z.string())
})

test("reads well-formed parameters", () => {
  expect(search.parse({ year: "2025", page: "2", query: "Ada" })).toEqual({ year: "2025", page: 2, query: "Ada" })
})

test("ignores a missing, malformed or repeated parameter instead of failing", () => {
  expect(search.parse({})).toEqual({})
  expect(search.parse({ year: ["2024", "2025"], page: "0" })).toEqual({ year: undefined, page: undefined })
  expect(search.parse({ page: "two" }).page).toBeUndefined()
})

test("keeps the first value of a repeated parameter when asked to", () => {
  expect(search.parse({ query: ["Ada", "Grace"] }).query).toBe("Ada")
})

test("refuses a value of the wrong type in a link when compiled, and ignores it when opened", () => {
  // @ts-expect-error The query is text.
  const link: z.input<typeof search> = { query: 5 }
  expect(search.parse(link)).toEqual({ query: undefined })
})
