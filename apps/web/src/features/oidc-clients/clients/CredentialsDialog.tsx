import type { OidcClientUpdate } from "@csk-hub/api-client"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { InputField } from "@/shared/forms/fields"
import { Button } from "@/shared/ui/base/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"

/** The only time a client's secret can be read. */
export function CredentialsDialog({
  credentials,
  onClose
}: {
  credentials: OidcClientUpdate["credentials"] | undefined
  onClose: () => void
}) {
  const t = useTranslations("OidcClients")
  return (
    <Dialog
      open={Boolean(credentials)}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("credentials")}</DialogTitle>
        </DialogHeader>
        <p>{t("secretWarning")}</p>
        <InputField label={t("clientId")} value={credentials?.clientId ?? ""} readOnly />
        {credentials?.secret ? <ClientSecret secret={credentials.secret} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function ClientSecret({ secret }: { secret: string }) {
  const t = useTranslations("OidcClients")
  const [feedback, setFeedback] = useState<"copied" | "copyFailed">()

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(secret)
      setFeedback("copied")
    } catch {
      setFeedback("copyFailed")
    }
  }

  return (
    <>
      <InputField label={t("secret")} value={secret} readOnly autoComplete="off" />
      <Button onClick={copySecret}>{t("copy")}</Button>
      {feedback ? <p role={feedback === "copyFailed" ? "alert" : "status"}>{t(feedback)}</p> : null}
    </>
  )
}
