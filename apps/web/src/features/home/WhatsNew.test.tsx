import { expect, test } from "bun:test"
import { getCurrentRelease, validate } from "@chalmers-choir/release-notes"
import { locales } from "@csk-hub/shared/core/i18n/locales"
import { renderToStaticMarkup } from "react-dom/server"
import file from "../../../../../releases/v0.6.0.json"
import latestFile from "../../../../../releases/v0.9.0.json"
import { resolveReleases } from "./releases"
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

test("a DEV commit preview shows source-tree history without claiming a current release", () => {
  const announcements = [file, latestFile].map((note) => validate(note, ["sv", "en", "de"]))
  const options = {
    version: "dev-abcdef-123-1",
    environment: "development",
    locale: "en",
    defaultLocale: "sv"
  } as const
  const preview = resolveReleases(announcements, options, "0.9.2")
  expect(preview.current).toBeUndefined()
  expect(preview.history.map((release) => release.version)).toEqual(["0.9.0", "0.6.0"])

  const release = resolveReleases(announcements, { ...options, version: "0.6.0", environment: "production" }, "0.9.2")
  expect(release.current?.version).toBe("0.6.0")
  expect(release.history.map((entry) => entry.version)).toEqual(["0.6.0"])
})
