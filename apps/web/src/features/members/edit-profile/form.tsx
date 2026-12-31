import { VOICE_DIVISIONS, type VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { useMutation } from "@tanstack/react-query"
import { type FormEvent, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { saveVoicesMutation } from "../mutations"

export function EditProfileForm({ memberId, initialVoices }: { memberId: string; initialVoices: VoiceDivision[] }) {
  const t = useTranslations("MemberProfiles")
  const [voices, setVoices] = useState(initialVoices)
  const save = useMutation(saveVoicesMutation)
  const pending = save.isPending
  const savedVoices = save.data?.voices ?? initialVoices
  const changed = voices.length !== savedVoices.length || voices.some((voice) => !savedVoices.includes(voice))

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    save.mutate({ memberId, voices })
  }

  return (
    <form onSubmit={submit} className="flex flex-col">
      <Card size="sm">
        <CardContent>
          <fieldset disabled={pending}>
            <legend className="mb-1 font-heading text-base font-semibold">{t("canSing")}</legend>
            <p className="mb-3 text-xs text-muted-foreground">{t("selfReported")}</p>
            <div className="grid grid-cols-4 gap-2">
              {VOICE_DIVISIONS.map((voice) => (
                <label
                  key={voice}
                  htmlFor={`voice-${voice}`}
                  className="flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-1.5 py-2 has-data-checked:border-primary has-data-checked:bg-primary/5"
                >
                  <Checkbox
                    id={`voice-${voice}`}
                    name="voices"
                    value={voice}
                    checked={voices.includes(voice)}
                    disabled={pending}
                    onCheckedChange={(checked) =>
                      setVoices((current) =>
                        checked ? [...current, voice] : current.filter((value) => value !== voice)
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
              <p className="mr-auto text-sm text-destructive" role="alert">
                {t(`editErrors.${save.error.kind}`)}
              </p>
            ) : null}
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
