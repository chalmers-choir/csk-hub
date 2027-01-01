import type { ProfileEditor } from "@csk-hub/api-client"
import { VOICE_DIVISIONS, type VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { useMutation } from "@tanstack/react-query"
import { type SubmitEvent, useState } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { saveVoicesMutation } from "../mutations"
import { FieldError } from "@/shared/ui/base/field"

/** What a member can sing. The Voices they are placed to sing are ticked and stay so. */
export function EditProfileForm({ memberId, profile }: { memberId: string; profile: ProfileEditor }) {
  const t = useTranslations("MemberProfiles")
  const format = useFormatter()
  const [chosen, setChosen] = useState(profile.voices)
  const save = useMutation(saveVoicesMutation)
  const pending = save.isPending
  const { voices: savedVoices, placed } = save.data ?? profile
  const isPlaced = (voice: VoiceDivision) => placed.some((placement) => placement.voice === voice)
  const voices = VOICE_DIVISIONS.filter((voice) => chosen.includes(voice) || isPlaced(voice))
  const changed = voices.length !== savedVoices.length || voices.some((voice) => !savedVoices.includes(voice))

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    save.mutate({ memberId, voices })
  }

  return (
    <form onSubmit={submit} className="flex flex-col">
      <Card size="sm">
        <CardContent>
          <fieldset disabled={pending} aria-describedby={placed.length > 0 ? "placed-voices" : undefined}>
            <legend className="mb-3 font-heading text-base font-semibold">{t("canSing")}</legend>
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
                    disabled={pending || isPlaced(voice)}
                    onCheckedChange={(checked) =>
                      setChosen((current) =>
                        checked ? [...current, voice] : current.filter((value) => value !== voice)
                      )
                    }
                  />
                  <span className="font-medium">{voice}</span>
                </label>
              ))}
            </div>
            {placed.length > 0 ? (
              <p id="placed-voices" className="mt-3 text-sm text-muted-foreground">
                {t("placedVoices", { names: format.list(placed.map(({ singsAs }) => singsAs)) })}
              </p>
            ) : null}
          </fieldset>
          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            {save.error ? <FieldError className="mr-auto">{t(`editErrors.${save.error.kind}`)}</FieldError> : null}
            {save.isSuccess && !changed ? (
              <p className="mr-auto text-sm text-muted-foreground" role="status">
                {t("profileSaved")}
              </p>
            ) : null}
            <Button type="submit" size="sm" disabled={pending || !changed}>
              {t(pending ? "savingProfile" : "saveProfile")}
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  )
}
