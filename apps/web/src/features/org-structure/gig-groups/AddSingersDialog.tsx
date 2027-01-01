import type { Person } from "@csk-hub/shared/features/org-structure/model"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { PlusIcon } from "lucide-react"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/shared/ui/base/dialog"
import { PersonPicker } from "../PersonPicker"

/** Joiners are only saved with the rest of the line-up. */
export function AddSingersDialog({
  voice,
  people,
  onAdd
}: {
  voice: VoiceDivision
  people: Person[]
  onAdd: (people: Person[]) => void
}) {
  const t = useTranslations("OrgAdmin.gigGroups")
  const common = useTranslations("Common")
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button type="button" variant="ghost" size="sm" className="self-start" aria-label={t("addVoice", { voice })}>
            <PlusIcon aria-hidden="true" />
            {t("add")}
          </Button>
        }
      />
      <DialogContent className="max-h-[calc(100dvh-2rem)] min-h-0 overflow-y-auto overscroll-contain">
        <DialogHeader>
          <DialogTitle>{t("addVoice", { voice })}</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-6"
          onSubmit={(event) => {
            event.preventDefault()
            onAdd(people.filter(({ id }) => picked.includes(id)))
            setPicked([])
            setOpen(false)
          }}
        >
          <PersonPicker
            label={t("eligible", { voice })}
            people={people}
            value={picked}
            onValueChange={setPicked}
            multiple
          />
          <div className="flex gap-3">
            <Button type="submit">{t("add")}</Button>
            <DialogClose render={<Button type="button" variant="ghost" />}>{common("cancel")}</DialogClose>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
