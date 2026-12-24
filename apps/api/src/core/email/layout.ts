import { app } from "@csk-hub/shared/core/config/app"
import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import { html } from "hono/html"

type EmailLink = { label: string; url: string }

/** What an email says. `renderEmail` turns it into the formatted email and its plain-text version. */
export type EmailContent = {
  subject: string
  heading: string
  paragraphs: string[]
  /** The button, with the text above the same address written out. */
  action?: EmailLink & { fallback: string }
  /** A code to type in, shown large. */
  code?: string
  link?: EmailLink
  /** A short version in English, for a recipient who may not read the email's language. */
  english?: string
  /** Small print at the end, such as what to do if the email was unexpected. */
  notes: string[]
}

const font = "font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
const monospace = "font-family:ui-monospace,Menlo,Consolas,monospace"

const englishHeading = "In English"

// Email clients read neither the app's stylesheet nor oklch colours, so its theme is repeated here in hex.
const darkTheme = `
  .page { background-color: #211d1a !important; }
  .card { background-color: #2e2b27 !important; border-color: #484441 !important; }
  .text { color: #f8f5f0 !important; }
  .muted { color: #bfbab4 !important; }
  .code { background-color: #484441 !important; color: #f8f5f0 !important; }
  .rule { border-color: #484441 !important; }
  .link { color: #c4b4ff !important; }
`

/** `origin` is Hub's own address, where the logo is. */
export function renderEmail(content: EmailContent, { locale, origin }: { locale: Locale; origin: string }) {
  return { subject: content.subject, text: renderText(content), html: renderHtml(content, locale, origin) }
}

function renderText({ paragraphs, action, code, link, english, notes }: EmailContent): string {
  return [
    ...paragraphs,
    ...(code ? [code] : []),
    ...(action ? [`${action.label}:\n${action.url}`] : []),
    ...(link ? [`${link.label}:\n${link.url}`] : []),
    ...notes,
    ...(english ? [`${englishHeading}:\n${english}`] : []),
    `-- \n${app.name}`
  ].join("\n\n")
}

// Tables and inline styles, because Outlook ignores most other layout.
function renderHtml(content: EmailContent, locale: Locale, origin: string): string {
  const { subject, heading, paragraphs, action, code, link, english, notes } = content

  const document = html`<!doctype html>
    <html lang="${locale}">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <meta name="supported-color-schemes" content="light dark" />
        <title>${subject}</title>
        <style>
      @media (prefers-color-scheme: dark) {${darkTheme}}
    </style>
      </head>
      <body class="page" style="margin:0;padding:0;background-color:#faf6ee">
        <div style="display:none;max-height:0;overflow:hidden">${paragraphs[0]}</div>
        <table
          role="presentation"
          class="page"
          width="100%"
          cellpadding="0"
          cellspacing="0"
          style="background-color:#faf6ee"
        >
          <tr>
            <td align="center" style="padding:32px 16px">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">
                <tr>
                  <td style="padding:0 4px 20px">
                    <table role="presentation" cellpadding="0" cellspacing="0">
                      <tr>
                        <td>
                          <img
                            src="${new URL("/web-app-manifest-192x192.png", origin).href}"
                            width="48"
                            height="48"
                            alt=""
                            style="display:block;border:0;border-radius:12px"
                          />
                        </td>
                        <td class="text" style="padding-left:12px;${font};font-size:18px;font-weight:600;color:#211c18">
                          ${app.name}
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td
                    class="card"
                    style="padding:32px 28px;background-color:#fefbf7;border:1px solid #e4dfd6;border-radius:14px"
                  >
                    <h1
                      class="text"
                      style="margin:0 0 16px;${font};font-size:24px;line-height:32px;font-weight:600;color:#211c18"
                    >
                      ${heading}
                    </h1>
                    ${paragraphs.map(
                      (paragraph) =>
                        html`<p
                          class="text"
                          style="margin:0 0 16px;${font};font-size:16px;line-height:25px;color:#211c18"
                        >
                          ${paragraph}
                        </p>`
                    )}
                    ${
                      code &&
                      html`<p
                        class="code"
                        style="margin:24px 0;padding:18px 12px;background-color:#f0ece5;border-radius:10px;text-align:center;${monospace};font-size:32px;line-height:40px;font-weight:600;letter-spacing:8px;color:#211c18"
                      >
                        ${code}
                      </p>`
                    }
                    ${
                      action &&
                      html`<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0">
                        <tr>
                          <td style="background-color:#7008e7;border-radius:10px">
                            <a
                              href="${action.url}"
                              style="display:inline-block;padding:13px 24px;${font};font-size:16px;line-height:22px;font-weight:600;color:#f5f3ff;text-decoration:none"
                              >${action.label}</a
                            >
                          </td>
                        </tr>
                      </table>`
                    }
                    ${
                      link &&
                      html`<p style="margin:0 0 16px;${font};font-size:14px;line-height:22px">
                        <a class="link" href="${link.url}" style="color:#7008e7">${link.label}</a>
                      </p>`
                    }
                    ${
                      english &&
                      html`<div lang="en">
                        <div
                          class="rule"
                          style="margin-top:24px;border-top:1px solid #e4dfd6;font-size:0;line-height:0"
                        >
                          &nbsp;
                        </div>
                        <h2
                          class="text"
                          style="margin:16px 0 6px;${font};font-size:16px;line-height:25px;font-weight:600;color:#211c18"
                        >
                          ${englishHeading}
                        </h2>
                        <p class="text" style="margin:0;${font};font-size:16px;line-height:25px;color:#211c18">
                          ${english}
                        </p>
                      </div>`
                    }
                    <div class="rule" style="margin-top:24px;border-top:1px solid #e4dfd6;font-size:0;line-height:0">
                      &nbsp;
                    </div>
                    ${notes.map(
                      (note) =>
                        html`<p
                          class="muted"
                          style="margin:12px 0 0;${font};font-size:13px;line-height:20px;color:#68625c"
                        >
                          ${note}
                        </p>`
                    )}
                    ${
                      action &&
                      html`<p
                        class="muted"
                        style="margin:12px 0 0;${font};font-size:13px;line-height:20px;color:#68625c"
                      >
                        ${action.fallback}<br /><a
                          class="link"
                          href="${action.url}"
                          style="color:#7008e7;word-break:break-all"
                          >${action.url}</a
                        >
                      </p>`
                    }
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>`
  return document.toString()
}
