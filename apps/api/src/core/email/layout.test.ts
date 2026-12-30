import { describe, expect, test } from "bun:test"
import { locales } from "@csk-hub/shared/core/i18n/locales"
import { renderEmail } from "./layout"
import { emailTemplates } from "./templates"

const origin = "https://hub.example.test"
const url = `${origin}/api/auth/reset-password/abc?callbackURL=%2Freset-password`

describe("renderEmail", () => {
  for (const locale of locales) {
    const templates = emailTemplates[locale]

    test(`puts the links in both versions (${locale})`, () => {
      for (const content of [templates.resetPassword({ name: "Singer", url }), templates.emailVerification({ url })]) {
        const email = renderEmail(content, { locale, origin })
        expect(email.text).toContain(`\n${url}\n`)
        expect(email.html).toContain(`<html lang="${locale}">`)
        expect(email.html).toContain(`href="${url.replaceAll("&", "&amp;")}"`)
      }
    })
  }

  test("the Swedish password email also explains the link in English", () => {
    const { text, html } = renderEmail(emailTemplates.sv.resetPassword({ name: "Singer", url }), {
      locale: "sv",
      origin
    })
    expect(text).toContain("In English:\nYou have been invited")
    expect(html).toContain("You have been invited")
  })

  test("shows a name as text, never as markup", () => {
    const name = '<a href="https://attacker.example">Anna</a>'
    const { html } = renderEmail(emailTemplates.en.resetPassword({ name, url }), { locale: "en", origin })

    expect(html).not.toContain(name)
    expect(html).toContain("&lt;a href=")
  })
})
