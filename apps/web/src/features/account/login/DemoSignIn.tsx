import { useId } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"

/** Accounts that `seed-demo` creates, with the password it gives them all in a local database. */
const PASSWORD = "password"
const BY_ACCESS = [
  { label: "admin", identifier: "admin@example.com" },
  { label: "member", identifier: "medlem@example.com" }
] as const
const BY_POSITION = [
  { position: "Chair", identifier: "singer-011@example.com" },
  { position: "ViceChair", identifier: "singer-012@example.com" },
  { position: "Secretary", identifier: "singer-013@example.com" },
  { position: "Conductor", identifier: "singer-015@example.com" },
  { position: "OrganisationGigCoordinator", identifier: "singer-014@example.com" },
  { position: "FirstConcertMaster", identifier: "konsertmastare@example.com" }
] as const

/** One-click sign-in as someone from the demo data. Only the development server renders it. */
export function DemoSignIn({
  disabled,
  onSignIn
}: {
  disabled: boolean
  onSignIn: (credentials: { identifier: string; password: string }) => void
}) {
  const t = useTranslations("Public.login.demo")
  const positions = useTranslations("Groups.positionLabels")
  const titleId = useId()
  const accounts = [
    ...BY_ACCESS.map(({ label, identifier }) => ({ label: t(label), identifier })),
    ...BY_POSITION.map(({ position, identifier }) => ({ label: positions(position), identifier }))
  ]

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3 border-t pt-4">
      <div>
        <h2 id={titleId} className="font-medium text-sm">
          {t("title")}
        </h2>
        <p className="text-muted-foreground text-xs">{t("description")}</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {accounts.map(({ label, identifier }) => (
          <Button
            key={identifier}
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => onSignIn({ identifier, password: PASSWORD })}
          >
            {label}
          </Button>
        ))}
      </div>
    </section>
  )
}
