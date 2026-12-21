import { expect, test } from "bun:test"
import { getCurrentRelease, validate } from "@chalmers-choir/release-notes"
import { locales } from "@csk-hub/shared/core/i18n/locales"
import { renderToStaticMarkup } from "react-dom/server"
import file from "../../../../../releases/v0.6.0.json"
import { ReleaseNotes } from "./WhatsNew"

test("Hub renders localized notes only for the matching version", () => {
  const releases = [validate(file, ["sv", "en", "de"])]
  for (const locale of locales) {
    const options = { version: file.version, locale, defaultLocale: "sv", environment: "production" } as const
    const release = getCurrentRelease(releases, options)
    if (!release) throw Error("Missing announcement")
    expect(renderToStaticMarkup(<ReleaseNotes release={release} />).match(/<h3/g)?.length).toBe(release.changes.length)
    expect(getCurrentRelease(releases, { ...options, version: "0.6.1" })).toBeUndefined()
  }
})
