import {
  type MembershipSelection,
  VISIBILITY_CHOIRS,
  visibilitySchema,
  type Visibility,
  visibleToChoirs
} from "@csk-hub/shared/shared/visibility"
import { LockIcon, Settings2Icon } from "lucide-react"
import { useId, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button, buttonVariants } from "@/shared/ui/base/button"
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
import { Switch } from "@/shared/ui/base/switch"
import { MembershipFields, useMembershipNames } from "./Membership"

/** What an address from before the choice shows to others: nobody, or everyone in CSK. */
export function visibilityOf(visibleToAll: boolean, former: boolean): Visibility {
  return { ...visibleToChoirs([]), csk: visibleToAll, former: visibleToAll && former }
}

type Scope = "CSK" | Visibility["choirs"][number]

/** Who already has access through the audience, so that a switch that is off doesn't look like no access. */
type InAudience = { scopes: readonly Scope[]; membership: MembershipSelection }

export function VisibilityPreferences({
  value,
  onChange,
  inAudience,
  kind
}: {
  value: Visibility
  inAudience: InAudience
  onChange: (value: Visibility) => void
  kind: "post" | "event"
}) {
  const [open, setOpen] = useState(false)
  const t = useTranslations("Audience")
  const scope = value.csk ? "CSK" : value.choirs.join(", ")
  const members = useMembershipNames()(value)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger type="button" className={buttonVariants({ variant: "outline", size: "sm" })}>
        <Settings2Icon aria-hidden="true" />
        {t("preferences")}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <PreferencesFields
          kind={kind}
          inAudience={inAudience}
          initial={value}
          onDone={(visibility) => {
            onChange(visibility)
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
  inAudience,
  kind,
  onDone
}: {
  initial: Visibility
  inAudience: InAudience
  kind: "post" | "event"
  onDone: (value: Visibility) => void
}) {
  const [value, set] = useState(initial)
  const t = useTranslations("Audience")
  const common = useTranslations("Common")
  const id = useId()
  const audienceStatuses = useMembershipNames()(inAudience.membership)
  const isInAudience = (name: Scope) => inAudience.scopes.includes(name) && audienceStatuses !== ""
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
              {isInAudience(name) ? (
                <span id={`${id}${name}-hint`} className="block text-xs text-muted-foreground">
                  {t("alreadyInAudience", { statuses: audienceStatuses })}
                </span>
              ) : null}
            </label>
            <Switch
              id={id + name}
              aria-label={name}
              aria-describedby={isInAudience(name) ? `${id}${name}-hint` : undefined}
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
      <MembershipFields value={value} onChange={(change) => set({ ...value, ...change })} />
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>{common("cancel")}</DialogClose>
        <Button type="button" disabled={invalid} onClick={() => onDone(value)}>
          {t("done")}
        </Button>
      </DialogFooter>
    </>
  )
}

/** In place of the preferences when an audience is private, as for committees and pateter. */
export function PrivateAudience({ kind }: { kind: "post" | "event" }) {
  const t = useTranslations("Audience")
  return (
    <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
      <LockIcon aria-hidden="true" className="size-4" />
      {t(kind === "post" ? "privatePost" : "privateEvent")}
    </span>
  )
}
