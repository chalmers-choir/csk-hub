import { minPasswordLength } from "@csk-hub/shared/shared/schemas"
import { useMutation } from "@tanstack/react-query"
import { getRouteApi, Link } from "@tanstack/react-router"
import { useState } from "react"
import { useSessionChanged } from "@/core/auth/session-sync"
import { useTranslations } from "@/core/i18n/translations"
import { useAppForm } from "@/shared/forms/form"
import { Button } from "@/shared/ui/base/button"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { FieldError, FieldGroup, FieldLabel } from "@/shared/ui/base/field"
import { activateAccountMutation } from "./mutations"

const activateRoute = getRouteApi("/_public/activate")

export function ActivationForm() {
  const t = useTranslations("Public.activation")
  const tInfo = useTranslations("Public.info")
  const [policyRead, setPolicyRead] = useState(false)
  const sessionChanged = useSessionChanged()
  const { error } = activateRoute.useSearch()
  const activate = useMutation(activateAccountMutation)
  const failure = activate.error?.kind
  const invalidLink = failure === "invalid-link" || error === "INVALID_TOKEN"

  // The fields clear once the activation settles, whether or not it went through.
  const form = useAppForm({
    defaultValues: { password: "", confirmPassword: "" },
    onSubmit: ({ value }) =>
      activate.mutate(value, {
        onSuccess: (redirectTo) => void sessionChanged(redirectTo),
        onSettled: () => form.reset()
      })
  })

  if (activate.isSuccess)
    return (
      <>
        <header>
          <h1 className="text-2xl font-semibold">{t("completeTitle")}</h1>
          <p>{t("completeDescription")}</p>
        </header>
        <Link className="underline" to={activate.data}>
          {t("continue")}
        </Link>
      </>
    )

  return (
    <>
      <header>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("description")}</p>
      </header>
      {invalidLink ? (
        <div className="space-y-2">
          <p className="text-destructive">{t("invalidLink")}</p>
          <Link className="underline" to="/forgot-password">
            {t("requestFreshLink")}
          </Link>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (policyRead) void form.handleSubmit()
          }}
          className="space-y-4"
        >
          <div className="space-y-3 rounded-lg border p-4 text-sm">
            <p>
              {t.rich("privacyNotice", {
                policy: () => (
                  <Link to="/privacy" target="_blank" rel="noreferrer" className="underline underline-offset-4">
                    {tInfo("privacyTitle")}
                  </Link>
                )
              })}
            </p>
            <div className="flex items-start gap-2">
              <Checkbox id="activation-policy-read" checked={policyRead} onCheckedChange={setPolicyRead} />
              <FieldLabel htmlFor="activation-policy-read">{t("privacyRead")}</FieldLabel>
            </div>
          </div>
          <FieldGroup>
            <form.AppField name="password">
              {(field) => (
                <field.InputField
                  label={t("password")}
                  type="password"
                  autoComplete="new-password"
                  minLength={minPasswordLength}
                />
              )}
            </form.AppField>
            <form.AppField name="confirmPassword">
              {(field) => (
                <field.InputField
                  label={t("confirmPassword")}
                  type="password"
                  autoComplete="new-password"
                  minLength={minPasswordLength}
                />
              )}
            </form.AppField>
            <FieldError>
              {failure === "password-too-short"
                ? t("errors.password-too-short", { count: minPasswordLength })
                : failure
                  ? t(`errors.${failure}`)
                  : undefined}
            </FieldError>
          </FieldGroup>
          <Button type="submit" disabled={!policyRead || activate.isPending}>
            {activate.isPending ? t("submitting") : t("submit")}
          </Button>
        </form>
      )}
    </>
  )
}
