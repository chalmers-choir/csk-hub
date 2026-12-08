import { expect, test } from "bun:test"
import messages from "@messages/en.json"
import { QueryClient } from "@tanstack/react-query"
import { createMemoryHistory, RouterContextProvider } from "@tanstack/react-router"
import { renderToStaticMarkup } from "react-dom/server"
import { createAppRouter } from "@/app/AppRouter"
import { I18nProvider } from "@/core/i18n/I18nProvider"
import { getTranslator } from "@/core/i18n/messages"
import { SignInError } from "./SignInError"

// Other web tests replace the translation module. Render with the real catalogue in a fresh process.
if (process.env.CSK_SIGN_IN_ERROR_TEST_FILE !== import.meta.path) {
  test("renders sign-in errors with the real translations", async () => {
    const child = Bun.spawn([process.execPath, "test", import.meta.path], {
      env: { ...process.env, CSK_SIGN_IN_ERROR_TEST_FILE: import.meta.path },
      stdout: "pipe",
      stderr: "pipe"
    })
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text()
    ])
    if (exitCode !== 0) throw new Error(`${stdout}\n${stderr}`)
  })
} else {
  function renderError(error: string, description?: string) {
    const router = createAppRouter(new QueryClient(), {
      history: createMemoryHistory(),
      t: getTranslator("en")
    })
    return renderToStaticMarkup(
      <RouterContextProvider router={router}>
        <I18nProvider initial={{ locale: "en", messages }}>
          <SignInError error={error} description={description} />
        </I18nProvider>
      </RouterContextProvider>
    )
  }

  test("explains a rejected callback and shows the code and home link", () => {
    const html = renderError("invalid_redirect")
    expect(html).toContain(messages.Public.signInError.errors.invalid_redirect)
    expect(html).toContain("<code>invalid_redirect</code>")
    expect(html).toContain('href="/"')
  })

  test("uses the generic message and renders an unknown code and its description as text", () => {
    const html = renderError("<em>unknown</em>", "<strong>App details</strong>")
    expect(html).toContain(messages.Public.signInError.errors.generic)
    expect(html).toContain("<code>&lt;em&gt;unknown&lt;/em&gt;</code>")
    expect(html).toContain("&lt;strong&gt;App details&lt;/strong&gt;")
    expect(html).not.toContain("<strong>")
  })
}
