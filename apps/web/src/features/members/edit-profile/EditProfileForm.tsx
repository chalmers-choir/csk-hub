import type { ProfileEditor } from "@csk-hub/api-client"
import { VOICE_DIVISIONS, type VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { useMutation } from "@tanstack/react-query"
import { CheckIcon, PencilIcon } from "lucide-react"
import { type SubmitEvent, useState } from "react"
import { sessionScope, useSession } from "@/core/auth/session"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Reveal } from "@/shared/ui/Reveal"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { FieldError } from "@/shared/ui/base/field"
import { cn } from "@/shared/utils"
import { saveVoicesMutation } from "../mutations"

/** The reported Voices are read-only until editing. The Voices they are placed to sing always stay selected. */
export function EditProfileForm({ memberId, profile }: { memberId: string; profile: ProfileEditor }) {
  const t = useTranslations("MemberProfiles")
  const common = useTranslations("Common")
  const format = useFormatter()
  const [interacted, setInteracted] = useState(false)
  const [chosen, setChosen] = useState<VoiceDivision[] | null>(null)
  const [submitted, setSubmitted] = useState<VoiceDivision[] | null>(null)
  const account = sessionScope(useSession())
  const save = useMutation(saveVoicesMutation(account))
  const editing = chosen !== null
  const pending = submitted !== null || save.isPending
  const { voices: savedVoices, placed } = profile
  const isPlaced = (voice: VoiceDivision) => placed.some((placement) => placement.voice === voice)
  const current = chosen ?? submitted ?? savedVoices
  const voices = VOICE_DIVISIONS.filter((voice) => current.includes(voice) || isPlaced(voice))
  const changed = voices.length !== savedVoices.length || voices.some((voice) => !savedVoices.includes(voice))

  function edit() {
    if (pending) return
    save.reset()
    setInteracted(true)
    setChosen(savedVoices)
  }

  function cancel() {
    save.reset()
    setChosen(null)
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing || !changed || pending) return
    setSubmitted(voices)
    setChosen(null)
    save.mutate(
      { memberId, voices },
      {
        onSuccess: () => setSubmitted(null),
        onError: (_error, input) => {
          setSubmitted(null)
          setChosen(input.voices)
        }
      }
    )
  }

  return (
    <Card size="sm">
      <CardContent>
        <section aria-labelledby="can-sing-title">
          <div className="mb-3 flex items-center justify-between">
            <h2 id="can-sing-title" className="font-heading text-base font-semibold">
              {t("canSing")}
            </h2>
            {!editing ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={common("edit")}
                disabled={pending}
                onClick={edit}
              >
                <PencilIcon aria-hidden="true" />
              </Button>
            ) : null}
          </div>
          <Reveal interaction={interacted} key={editing ? "editing" : "view"}>
            {editing ? (
              <form onSubmit={submit}>
                <fieldset
                  aria-labelledby="can-sing-title"
                  aria-describedby={placed.length > 0 ? "placed-voices" : undefined}
                >
                  <div className="grid grid-cols-4 gap-2">
                    {VOICE_DIVISIONS.map((voice) => (
                      <label
                        key={voice}
                        htmlFor={`voice-${voice}`}
                        className="flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-1.5 py-2 has-data-checked:border-primary has-data-checked:bg-primary/5 has-data-disabled:cursor-not-allowed"
                      >
                        <Checkbox
                          id={`voice-${voice}`}
                          name="voices"
                          value={voice}
                          checked={voices.includes(voice)}
                          disabled={isPlaced(voice)}
                          onCheckedChange={(checked) =>
                            setChosen(
                              (previous) =>
                                previous &&
                                (checked ? [...previous, voice] : previous.filter((value) => value !== voice))
                            )
                          }
                        />
                        <span className="font-medium">{voice}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                  {save.error ? (
                    <FieldError className="mr-auto">{t(`editErrors.${save.error.kind}`)}</FieldError>
                  ) : null}
                  <Button type="button" size="sm" variant="outline" onClick={cancel}>
                    {common("cancel")}
                  </Button>
                  <Button type="submit" size="sm" disabled={!changed}>
                    {common("save")}
                  </Button>
                </div>
              </form>
            ) : (
              <ul aria-labelledby="can-sing-title" className="grid grid-cols-4 gap-2">
                {VOICE_DIVISIONS.map((voice) => {
                  const selected = voices.includes(voice)
                  return (
                    <li
                      key={voice}
                      className={cn(
                        "flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-1.5 py-2 font-medium",
                        selected ? "border-primary bg-primary/5" : "text-muted-foreground"
                      )}
                    >
                      {selected ? <CheckIcon aria-hidden="true" className="size-4 text-primary" /> : null}
                      {voice}
                      <span className="sr-only">{selected ? t("canSingVoice") : t("cannotSingVoice")}</span>
                    </li>
                  )
                })}
              </ul>
            )}
            {placed.length > 0 ? (
              <p id="placed-voices" className="mt-3 text-sm text-muted-foreground">
                {t("placedVoices", { names: format.list(placed.map(({ singsAs }) => singsAs)) })}
              </p>
            ) : null}
          </Reveal>
        </section>
      </CardContent>
    </Card>
  )
}
