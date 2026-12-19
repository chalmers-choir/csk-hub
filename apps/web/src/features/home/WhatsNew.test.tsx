import { afterEach, describe, expect, test } from "bun:test"
import { locales } from "@csk-hub/shared/core/i18n/locales"
import { registerDom } from "@test/dom"
import { renderToStaticMarkup } from "react-dom/server"
import { IntlProvider } from "@/core/i18n/I18nProvider"
import { getMessages } from "@/core/i18n/messages"
import { releases } from "./releases"
import { ReleaseNotes, useWhatsNew } from "./WhatsNew"

registerDom()

function Home() {
  const { banner, link } = useWhatsNew()
  return (
    <>
      {banner}
      <footer>{link}</footer>
    </>
  )
}

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <IntlProvider locale="en" messages={getMessages("en")} timeZone="UTC">
      {node}
    </IntlProvider>
  )

afterEach(() => localStorage.clear())

describe("WhatsNew", () => {
  test("every release has notes in every locale", () => {
    for (const locale of locales) {
      for (const release of releases) {
        const markup = renderToStaticMarkup(
          <IntlProvider
            locale={locale}
            messages={getMessages(locale)}
            timeZone="UTC"
            onError={(error) => {
              throw error
            }}
          >
            <ReleaseNotes release={release} />
          </IntlProvider>
        )
        expect(markup.match(/<h3/g)?.length).toBe(release.notes.length)
      }
    }
  })

  test("shows the latest summary until it has been seen, then only the link", () => {
    const summary = getMessages("en").WhatsNew.releases[releases[0].key].summary
    const unseen = render(<Home />)
    expect(unseen).toContain(summary)
    expect(unseen).not.toContain("<footer><button")

    localStorage.setItem("csk-hub:whats-new", releases[0].version)
    const seen = render(<Home />)
    expect(seen).not.toContain(summary)
    expect(seen).toContain(`What&#x27;s new · v${releases[0].version}`)
  })
})
