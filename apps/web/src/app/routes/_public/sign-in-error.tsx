import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { pageTitle } from "@/core/navigation/page-title"
import { firstSearchParam } from "@/core/navigation/search"
import { SignInError } from "@/features/account/login"

export const Route = createFileRoute("/_public/sign-in-error")({
  validateSearch: z.object({
    error: firstSearchParam(z.string()),
    error_description: firstSearchParam(z.string())
  }),
  head: ({ match }) => pageTitle(match, match.context.t("Public.signInError.title")),
  component: SignInErrorRoute
})

function SignInErrorRoute() {
  const { error, error_description } = Route.useSearch()
  return <SignInError error={error} description={error_description} />
}
