import { ClipboardPaste } from "lucide-react"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Dialog, DialogContent, DialogTrigger } from "@/shared/ui/base/dialog"
import { type CheckedPlan, PastePlan, type Person } from "./PastePlan"
import { ReviewPlan } from "./ReviewPlan"

/**
 * Adds a plan written outside the Hub, often by an AI assistant, to a member's history. The Hub
 * says what each entry would do, and only what an Admin approves here is saved.
 */
export function HistoryPlanDialog({ person }: { person: Person }) {
  const t = useTranslations("OrgAdmin.memberHistory.fromPlan")
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant="outline" />}>
        <ClipboardPaste aria-hidden="true" />
        {t("open")}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        {/* Mounted only while open, so every opening starts without the last plan. */}
        <PlanSteps person={person} onClose={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

function PlanSteps({ person, onClose }: { person: Person; onClose: () => void }) {
  const [text, setText] = useState("")
  const [checked, setChecked] = useState<CheckedPlan | null>(null)
  return checked ? (
    <ReviewPlan person={person} {...checked} onBack={() => setChecked(null)} onClose={onClose} />
  ) : (
    <PastePlan person={person} text={text} onChange={setText} onChecked={setChecked} />
  )
}
