import { Link } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"

function errorMessage(error: string | undefined) {
  switch (error) {
    case "invalid_redirect":
    case "invalid_client":
    case "client_disabled":
    case "unauthorized_client":
      return error
    default:
      return "generic"
  }
}

export function SignInError({ error, description }: { error?: string; description?: string }) {
  const t = useTranslations("Public.signInError")

  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="font-semibold text-2xl tracking-normal">{t("title")}</h1>
        <p className="text-muted-foreground text-sm">{t(`errors.${errorMessage(error)}`)}</p>
        <p className="text-muted-foreground text-sm">{t("contact")}</p>
      </header>
      {(error || description) && (
        <div className="min-w-0 space-y-1 break-all text-muted-foreground text-xs">
          {error && <code>{error}</code>}
          {description && <p>{description}</p>}
        </div>
      )}
      <Link to="/" className="text-sm underline underline-offset-4">
        {t("home")}
      </Link>
    </>
  )
}
