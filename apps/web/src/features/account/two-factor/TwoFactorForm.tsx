import { useTranslations } from "@/core/i18n/translations"
import { InputField } from "@/shared/forms/fields"
import { Alert, AlertDescription } from "@/shared/ui/base/alert"
import { Button } from "@/shared/ui/base/button"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { Field, FieldGroup, FieldLabel } from "@/shared/ui/base/field"
import type { TwoFactorMethod } from "./service"
import { useTwoFactorForm } from "./use-two-factor-form"

export function TwoFactorForm() {
  const t = useTranslations("Public.twoFactor")
  const state = useTwoFactorForm()
  const methodDescription: Record<TwoFactorMethod, string> = {
    totp: t("totpDescription"),
    backup: t("backupDescription")
  }

  if (state.availableMethods.length === 0) {
    return (
      <Alert variant="destructive">
        <AlertDescription>{t("noMethod")}</AlertDescription>
      </Alert>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2">
        {[...state.availableMethods, "backup" as const].map((availableMethod) => (
          <Button
            key={availableMethod}
            type="button"
            variant={state.method === availableMethod ? "default" : "outline"}
            onClick={() => state.selectMethod(availableMethod)}
          >
            {availableMethod === "totp" ? t("authenticator") : t("recoveryCode")}
          </Button>
        ))}
      </div>
      <form onSubmit={state.verify}>
        <FieldGroup>
          <p className="text-sm text-muted-foreground">{methodDescription[state.method]}</p>
          <InputField
            label={t("securityCode")}
            inputMode={state.method === "backup" ? "text" : "numeric"}
            autoComplete={state.method === "backup" ? "off" : "one-time-code"}
            value={state.code}
            onChange={(event) => state.setCode(event.target.value)}
            required
            error={state.error}
          />
          <Field orientation="horizontal">
            <Checkbox id="trust-device" checked={state.trustDevice} onCheckedChange={state.setTrustDevice} />
            <FieldLabel htmlFor="trust-device" className="font-normal">
              {t("trustDevice")}
            </FieldLabel>
          </Field>
          <Button type="submit" disabled={state.pending}>
            {state.pending ? t("verifying") : t("verify")}
          </Button>
        </FieldGroup>
      </form>
    </div>
  )
}
