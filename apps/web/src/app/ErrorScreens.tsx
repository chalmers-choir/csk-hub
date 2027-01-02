import type { Locale } from "@csk-hub/shared/core/i18n/locales"
import { parseSafeInternalPath } from "@csk-hub/shared/core/navigation/navigation-utils"
import { useQueryErrorResetBoundary } from "@tanstack/react-query"
import { type ErrorComponentProps, Link, type NotFoundRouteProps, notFound, useRouter } from "@tanstack/react-router"
import { useEffect } from "react"
import { isUnavailable } from "@/core/api-client/result"
import { SessionLookupError } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import { buttonVariants } from "@/shared/ui/base/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/shared/ui/base/empty"
import { Spinner } from "@/shared/ui/base/spinner"
import { reportBrowserError } from "./browser-errors"
import { useDeploymentRecovery } from "./use-deployment-recovery"

function ErrorScreen({
  title,
  description,
  retry,
  signInReturnTo
}: {
  title: string
  description: string
  retry?: () => void
  signInReturnTo?: string
}) {
  const t = useTranslations("Errors")
  const navigation = useTranslations("Navigation")
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-8">
      <Empty>
        <EmptyHeader>
          <EmptyTitle>
            <h1 className="font-heading text-2xl font-semibold">{title}</h1>
          </EmptyTitle>
          <EmptyDescription>{description}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row justify-center">
          {retry ? (
            <button type="button" onClick={retry} className={buttonVariants()}>
              {t("retry")}
            </button>
          ) : null}
          {signInReturnTo === undefined ? (
            <Link to="/" className={buttonVariants({ variant: retry ? "outline" : "default" })}>
              {navigation("backToHome")}
            </Link>
          ) : (
            <Link
              to="/login"
              search={{ returnTo: parseSafeInternalPath(signInReturnTo) }}
              preload={false}
              className={buttonVariants({ variant: "outline" })}
            >
              {t("signIn")}
            </Link>
          )}
        </EmptyContent>
      </Empty>
    </main>
  )
}

/** A missing page, or a resource the User may not see: the two look the same. */
export function NotFoundScreen() {
  const t = useTranslations("Errors")
  return <ErrorScreen title={t("notFoundTitle")} description={t("notFoundDescription")} />
}

/** A page the User's role does not open, such as administration for an ordinary member. */
export function ForbiddenScreen() {
  const t = useTranslations("Errors")
  return <ErrorScreen title={t("forbiddenTitle")} description={t("forbiddenDescription")} />
}

/** An unexpected failure, such as the API being unreachable. */
export function FailedScreen({ retry }: { retry: () => void }) {
  const t = useTranslations("Errors")
  return <ErrorScreen title={t("failedTitle")} description={t("failedDescription")} retry={retry} />
}

// These labels must be available even when the locale bundle cannot load.
const startupLabels = {
  de: { title: "CSK Hub konnte nicht geladen werden", reload: "Seite neu laden" },
  en: { title: "CSK Hub could not load", reload: "Reload page" },
  sv: { title: "CSK Hub kunde inte laddas", reload: "Ladda om sidan" }
} satisfies Record<Locale, { title: string; reload: string }>

export function StartupFailure({ locale }: { locale: Locale }) {
  const { title, reload } = startupLabels[locale]
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-8">
      <Empty>
        <EmptyHeader>
          <EmptyTitle>
            <h1 className="font-heading text-2xl font-semibold">{title}</h1>
          </EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <button type="button" className={buttonVariants()} onClick={() => window.location.reload()}>
            {reload}
          </button>
        </EmptyContent>
      </Empty>
    </main>
  )
}

/** A page still loading its code or data, for pages without a loading state of their own. */
export function PendingScreen() {
  return (
    <main className="flex flex-1 items-center justify-center py-8" aria-busy="true">
      <Spinner />
    </main>
  )
}

/**
 * What a page the session's role does not open throws: a not-found carrying this, so the router
 * renders the forbidden screen in the page's place. A thrown `Error` would do the same, but the
 * router and React would report it in the console as a failure.
 */
const FORBIDDEN = { forbidden: true } as const

export function forbidden() {
  return notFound({ data: FORBIDDEN })
}

/** The not-found boundary of a guarded area: a refused role sees "No access", anything else "Page not found". */
export function MissingOrForbidden({ data }: NotFoundRouteProps) {
  return data === FORBIDDEN ? <ForbiddenScreen /> : <NotFoundScreen />
}

export function RouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter()
  const queries = useQueryErrorResetBoundary()
  const recovering = useDeploymentRecovery(error)
  const t = useTranslations("Errors")
  const retry = () => {
    queries.reset()
    reset()
    void router.invalidate()
  }
  useEffect(() => {
    if (!recovering) reportBrowserError(error)
  }, [error, recovering])
  if (isUnavailable(error)) return <NotFoundScreen />
  if (recovering) return <PendingScreen />
  if (error instanceof SessionLookupError)
    return (
      <ErrorScreen
        title={t("sessionFailedTitle")}
        description={t("sessionFailedDescription")}
        retry={retry}
        signInReturnTo={router.state.location.href}
      />
    )
  return <FailedScreen retry={retry} />
}
