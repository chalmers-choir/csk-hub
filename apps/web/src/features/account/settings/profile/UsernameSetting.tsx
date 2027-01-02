import { CircleCheckIcon, CircleXIcon, Loader2Icon } from "lucide-react"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Reveal } from "@/shared/ui/Reveal"
import { Button } from "@/shared/ui/base/button"
import { Field, FieldError, FieldLabel } from "@/shared/ui/base/field"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/shared/ui/base/input-group"
import { type UsernameAvailability, useUsernameSettings } from "./use-username-settings"

export function UsernameSetting({ initialUsername }: { initialUsername: string }) {
  const t = useTranslations("AccountSettings")
  const common = useTranslations("Common")
  const state = useUsernameSettings(initialUsername)
  const [interacted, setInteracted] = useState(false)
  const edit = () => {
    setInteracted(true)
    state.edit()
  }

  return (
    <div>
      <dt className="text-sm font-medium">{t("username")}</dt>
      <dd className="mt-1">
        <Reveal interaction={interacted} key={state.isEditing ? "editing" : `view-${state.currentUsername}`}>
          {state.isEditing ? (
            <form onSubmit={state.save}>
              <div className="mt-1 flex flex-col gap-2">
                <Field>
                  <FieldLabel className="sr-only" htmlFor="settings-username">
                    {t("username")}
                  </FieldLabel>
                  <InputGroup>
                    <InputGroupInput
                      id="settings-username"
                      value={state.username}
                      onChange={(event) => state.changeUsername(event.target.value)}
                      required
                    />
                    <UsernameAvailabilityIndicator
                      availability={state.availability}
                      message={state.availabilityMessage}
                    />
                  </InputGroup>
                  <FieldError>{state.error}</FieldError>
                </Field>
                <div className="flex items-center gap-3">
                  <Button type="submit" disabled={!state.canSave}>
                    {state.isPending ? t("saving") : t("saveUsername")}
                  </Button>
                  <Button type="button" variant="outline" onClick={state.cancel} disabled={state.isPending}>
                    {common("cancel")}
                  </Button>
                </div>
              </div>
            </form>
          ) : state.currentUsername ? (
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-muted-foreground">
                {t("usernameHandle", { username: state.currentUsername })}
              </span>
              <Button type="button" variant="outline" size="sm" onClick={edit} disabled={state.isPending}>
                {common("edit")}
              </Button>
            </div>
          ) : (
            <Button type="button" variant="outline" size="sm" onClick={edit} disabled={state.isPending}>
              {t("addUsername")}
            </Button>
          )}
        </Reveal>
        <p role="status" className="sr-only">
          {state.message}
        </p>
      </dd>
    </div>
  )
}

function UsernameAvailabilityIndicator({
  availability,
  message
}: {
  availability: UsernameAvailability
  message: string | undefined
}) {
  if (availability === "idle") return null

  return (
    <InputGroupAddon align="inline-end" aria-live="polite" aria-label={message}>
      {availability === "checking" ? <Loader2Icon className="animate-spin" aria-hidden="true" /> : null}
      {availability === "available" ? <CircleCheckIcon className="text-success" aria-hidden="true" /> : null}
      {availability === "unavailable" ? <CircleXIcon className="text-destructive" aria-hidden="true" /> : null}
    </InputGroupAddon>
  )
}
