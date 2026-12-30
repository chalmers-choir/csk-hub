import { CircleCheckIcon, TriangleAlertIcon } from "lucide-react"
import { useState } from "react"
import { authClient } from "@/core/auth/auth-client"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"

export function EmailVerification({ email, initialVerified }: { email: string; initialVerified: boolean }) {
  const t = useTranslations("AccountSettings")
  const [isSending, setIsSending] = useState(false)
  const [result, setResult] = useState<"sent" | "failed">()

  async function sendLink() {
    setIsSending(true)
    setResult(undefined)
    try {
      const { error } = await authClient.sendVerificationEmail({ email, callbackURL: "/me/settings" })
      setResult(error ? "failed" : "sent")
    } catch {
      setResult("failed")
    } finally {
      setIsSending(false)
    }
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <span className="break-all">{email}</span>
        {initialVerified ? (
          <CircleCheckIcon className="size-4 shrink-0 text-green-600" aria-label={t("emailVerified")} />
        ) : (
          <TriangleAlertIcon className="size-4 shrink-0 text-yellow-500" aria-label={t("emailNotVerified")} />
        )}
      </div>
      {!initialVerified && (
        <div className="mt-2 space-y-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void sendLink()} disabled={isSending}>
            {isSending ? t("sending") : t("verify")}
          </Button>
          {result === "sent" && <p role="status">{t("verificationSent", { email })}</p>}
          {result === "failed" && (
            <p role="alert" className="text-destructive">
              {t("sendVerificationFailed")}
            </p>
          )}
        </div>
      )}
    </>
  )
}
