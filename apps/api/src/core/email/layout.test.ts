import { describe, expect, test } from "bun:test"
import { locales } from "@csk-hub/shared/core/i18n/locales"
import { renderEmail } from "./layout"
import { emailTemplates } from "./templates"

const origin = "https://hub.example.test"
const url = `${origin}/api/auth/magic-link/verify?token=abc&callbackURL=%2Factivate`

describe("renderEmail", () => {
  for (const locale of locales) {
    const templates = emailTemplates[locale]

    test(`puts the links in both versions (${locale})`, () => {
      const privacyUrl = `${origin}/privacy`
      const email = renderEmail(templates.invitation({ url, privacyUrl }), { locale, origin })

      expect(email.text).toContain(`\n${url}\n`)
      expect(email.text).toContain(privacyUrl)
      expect(email.html).toContain(`<html lang="${locale}">`)
      expect(email.html).toContain(`href="${url.replaceAll("&", "&amp;")}"`)
      expect(email.html).toContain(`href="${privacyUrl}"`)
    })

    test(`puts the code in both versions (${locale})`, () => {
      const email = renderEmail(templates.emailVerificationOtp({ otp: "123456" }), { locale, origin })

      expect(email.text).toContain("\n123456\n")
      expect(email.html).toMatch(/>\s*123456\s*<\/p>/)
    })
  }

  test("an invitation in Swedish also says what it is in English", () => {
    const { text, html } = renderEmail(emailTemplates.sv.invitation({ url, privacyUrl: origin }), {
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
