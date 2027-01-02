import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { IntlProvider } from "@/core/i18n/I18nProvider"
import { getMessages } from "@/core/i18n/messages"
import { PostAudience } from "./PostAudience"

const cases = [
  { locale: "en", description: "Can sing B1" },
  { locale: "sv", description: "Kan sjunga B1" },
  { locale: "de", description: "Kann B1 singen" }
] as const

test.each(cases)(
  "keeps the audience badge compact in $locale with the full accessible label",
  ({ locale, description }) => {
    const html = renderToStaticMarkup(
      <IntlProvider locale={locale} messages={getMessages(locale)}>
        <PostAudience audienceAll={false} targets={[{ groupName: null, voiceCapability: "B1" }]} />
      </IntlProvider>
    )
    expect(html).toContain(`title="${description}"`)
    expect(html).toContain('<span aria-hidden="true">B1</span>')
    expect(html).toContain(`<span class="sr-only">${description}</span>`)
  }
)
