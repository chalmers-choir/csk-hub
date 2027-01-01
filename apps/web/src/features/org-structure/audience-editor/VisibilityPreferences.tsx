import { VISIBILITY_CHOIRS, visibilitySchema, type Visibility } from "@csk-hub/shared/shared/visibility"
import { Settings2Icon } from "lucide-react"
import { useId, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button, buttonVariants } from "@/shared/ui/base/button"
import { Checkbox } from "@/shared/ui/base/checkbox"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/shared/ui/base/dialog"
import { FieldError } from "@/shared/ui/base/field"
import { Switch } from "@/shared/ui/base/switch"

const statuses = ["active", "passive", "former"] as const

export function visibilityOf(visibleToAll: boolean, former: boolean): Visibility {
  return { csk: visibleToAll || former, choirs: [], active: true, passive: true, former }
}

export function VisibilityPreferences({
  value,
  aimAtActive,
  onChange,
  kind
}: {
  value: Visibility
  aimAtActive: boolean
  onChange: (value: Visibility, aim: boolean) => void
  kind: "post" | "event"
}) {
  const [open, setOpen] = useState(false)
  const t = useTranslations("Audience")
  const scope = value.csk ? "CSK" : value.choirs.join(", ")
  const members = statuses
    .filter((s) => value[s])
    .map((s) => t(s))
    .join(", ")
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger type="button" className={buttonVariants({ variant: "outline", size: "sm" })}>
        <Settings2Icon aria-hidden="true" />
        {t("preferences")}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <PreferencesFields
          kind={kind}
          initial={value}
          initialAim={aimAtActive}
          onDone={(visibility, aim) => {
            onChange(visibility, aim)
            setOpen(false)
          }}
        />
      </DialogContent>
      {scope && members ? (
        <span className="w-full text-xs text-muted-foreground">
          {[t("visibilityTitle"), scope, members].join(" · ")}
        </span>
      ) : null}
    </Dialog>
  )
}

function PreferencesFields({
  initial,
  initialAim,
  kind,
  onDone
}: {
  initial: Visibility
  initialAim: boolean
  kind: "post" | "event"
  onDone: (value: Visibility, aim: boolean) => void
}) {
  const [value, set] = useState(initial)
  const [aim, setAim] = useState(initialAim)
  const t = useTranslations("Audience")
  const common = useTranslations("Common")
  const id = useId()
  const invalid = !visibilitySchema.safeParse(value).success
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("visibilityTitle")}</DialogTitle>
        <DialogDescription>{t(kind === "post" ? "visibilityHelp" : "eventVisibilityHelp")}</DialogDescription>
      </DialogHeader>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">{t("choirs")}</legend>
        {(["CSK", ...VISIBILITY_CHOIRS] as const).map((name) => (
          <div
            key={name}
            className="flex items-center justify-between gap-3 text-sm has-disabled:text-muted-foreground"
          >
            <label className="grow py-1.5" htmlFor={id + name}>
              {name}
            </label>
            <Switch
              id={id + name}
              aria-label={name}
              disabled={name !== "CSK" && value.csk}
              checked={value.csk || (name !== "CSK" && value.choirs.includes(name))}
              onCheckedChange={(checked) =>
                set({
                  ...value,
                  ...(name === "CSK"
                    ? { csk: checked, choirs: [] }
                    : { choirs: VISIBILITY_CHOIRS.filter((c) => (c === name ? checked : value.choirs.includes(c))) })
                })
              }
            />
          </div>
        ))}
      </fieldset>
      <fieldset>
        <legend className="mb-3 text-sm font-semibold">{t("membership")}</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-3">
          {statuses.map((status) => (
            <label key={status} className="flex items-center gap-2 text-sm" htmlFor={id + status}>
              <Checkbox
                id={id + status}
                checked={value[status]}
                onCheckedChange={(checked) => set({ ...value, [status]: checked })}
              />
              {t(status)}
            </label>
          ))}
        </div>
        <FieldError className="mt-2">{invalid ? t("invalidMembership") : undefined}</FieldError>
      </fieldset>
      <div className="border-t pt-4">
        <label className="flex items-center gap-2 text-sm font-medium" htmlFor={`${id}aim`}>
          <Checkbox id={`${id}aim`} checked={aim} onCheckedChange={setAim} />
          {t("aimAtActive")}
        </label>
        <p className="mt-1 pl-6 text-xs text-muted-foreground">{t(kind === "post" ? "postAimHelp" : "eventAimHelp")}</p>
      </div>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>{common("cancel")}</DialogClose>
        <Button type="button" disabled={invalid} onClick={() => onDone(value, aim)}>
          {t("done")}
        </Button>
      </DialogFooter>
    </>
  )
}
