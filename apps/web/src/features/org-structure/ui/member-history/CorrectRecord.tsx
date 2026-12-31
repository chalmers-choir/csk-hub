import { stockholmToday } from "@csk-hub/shared/core/dates"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Suspense, useState } from "react"
import { useCapabilities } from "@/core/api-client/capabilities"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { memberHistoryQuery } from "../../queries"
import type { DialogState } from "./history-options"
import { CorrectMembershipDialog } from "./MembershipDialogs"
import { CorrectPlacementDialog } from "./PlacementDialogs"
import { CorrectTenureDialog } from "./TenureDialogs"

/** A record a roster page shows; a Choir placement is the one in that Choir that has not ended. */
export type RecordRef =
  | { kind: "appointment"; id: string }
  | { kind: "membership"; id: string }
  | { kind: "placement"; choirId: string }

/**
 * Corrects a current record where a roster page shows it, with the same editor as the member's
 * history. The history is read only once the button is pressed.
 */
export function CorrectRecord({ userId, record, name }: { userId: string; record: RecordRef; name: string }) {
  const t = useTranslations("OrgAdmin.memberHistory")
  const mayCorrect = useCapabilities()?.permissions.manageOrganisation
  const [open, setOpen] = useState(false)
  // Mounted from the first press on, so the dialog can animate out after it closes.
  const [requested, setRequested] = useState(false)
  if (!mayCorrect) return null
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-label={t("correctFor", { name })}
        onClick={() => {
          setRequested(true)
          setOpen(true)
        }}
      >
        {t("correct")}
      </Button>
      {requested ? (
        <Suspense fallback={null}>
          <LoadedRecord userId={userId} record={record} open={open} onOpenChange={setOpen} />
        </Suspense>
      ) : null}
    </>
  )
}

function LoadedRecord({ userId, record, ...dialog }: { userId: string; record: RecordRef } & DialogState) {
  const { data: history } = useSuspenseQuery(memberHistoryQuery(userId))
  const today = stockholmToday()
  switch (record.kind) {
    case "appointment": {
      const appointment = history.appointments.find(({ id }) => id === record.id)
      return appointment ? (
        <CorrectTenureDialog history={history} appointment={appointment} today={today} {...dialog} />
      ) : null
    }
    case "membership": {
      const membership = history.memberships.find(({ id }) => id === record.id)
      return membership ? <CorrectMembershipDialog membership={membership} {...dialog} /> : null
    }
    case "placement": {
      const placement = history.placements
        .filter(({ choirId, endDate }) => choirId === record.choirId && (endDate === null || endDate > today))
        .sort((a, b) => b.startDate.localeCompare(a.startDate))[0]
      return placement ? <CorrectPlacementDialog history={history} placement={placement} {...dialog} /> : null
    }
  }
}
