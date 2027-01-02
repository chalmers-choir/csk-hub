import type { EventAttendanceInput } from "@csk-hub/api-client"
import { compareVoices } from "@csk-hub/shared/features/voice/model"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Check, CircleAlert, ClipboardCheck, X } from "lucide-react"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/shared/ui/base/dialog"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { recordAttendanceMutation } from "../mutations"
import {
  eventAttendanceQuery,
  eventPageQuery,
  eventResponsesQuery,
  type EventPage,
  type EventAttendanceRoster
} from "../queries"
import { useEventErrorMessage } from "../errors"
import { differingResponse } from "./attendance-response"
import { FieldError } from "@/shared/ui/base/field"

type Attendance = NonNullable<EventPage["attendance"]>

export function AttendanceRow({ eventId, attendance }: { eventId: string; attendance: Attendance }) {
  const t = useTranslations("Events.attendance")
  const errorMessage = useEventErrorMessage()
  const save = useMutation(recordAttendanceMutation)
  // Shows the choice while it saves; a refused one falls back to what was saved before.
  const current = save.isPending ? save.variables.input.status : (attendance.own?.status ?? null)
  // The page renders this only for the viewer’s own attendance.
  return (
    <section className="rounded-3xl border border-primary/20 bg-primary/5 px-4 py-4 text-sm space-y-3">
      {(attendance.canSelfReport || attendance.own) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-medium">{t("question")}</h2>
            {attendance.own && !attendance.own.selfReported ? (
              <p className="text-muted-foreground text-xs">{t("staffRecorded")}</p>
            ) : null}
          </div>
          {attendance.canSelfReport ? (
            <div className="flex gap-2">
              <Button
                type="button"
                variant={current === "Present" ? "default" : "outline"}
                size="sm"
                aria-pressed={current === "Present"}
                onClick={() => save.mutate({ eventId, input: { kind: "self", status: "Present" } })}
              >
                <Check aria-hidden="true" />
                {t("yes")}
              </Button>
              <Button
                type="button"
                variant={current === "Absent" ? "default" : "outline"}
                size="sm"
                aria-pressed={current === "Absent"}
                onClick={() => save.mutate({ eventId, input: { kind: "self", status: "Absent" } })}
              >
                <X aria-hidden="true" />
                {t("no")}
              </Button>
            </div>
          ) : current ? (
            <span className="font-medium">{t(current)}</span>
          ) : null}
        </div>
      )}
      {save.isError ? <FieldError>{errorMessage(save.error.kind)}</FieldError> : null}
    </section>
  )
}

export function AttendanceDialog({
  eventId,
  readOnly,
  canViewResponses
}: {
  eventId: string
  readOnly: boolean
  canViewResponses: boolean
}) {
  const t = useTranslations("Events.attendance")
  const [open, setOpen] = useState(false)
  const queryClient = useQueryClient()
  const query = useQuery({ ...eventAttendanceQuery(eventId), enabled: open })
  const responses = useQuery({ ...eventResponsesQuery(eventId), enabled: open && canViewResponses })
  const answers = new Map(
    canViewResponses && !responses.isError
      ? (responses.data?.responses ?? []).map(({ userId, answer }) => [userId, answer] as const)
      : []
  )
  const responseLabels = useTranslations("Events.responses")
  const members = query.data?.members ?? []
  const voices = [...new Set(members.map((member) => member.voice))].sort((a, b) =>
    a === null ? 1 : b === null ? -1 : compareVoices(a, b)
  )
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        // The manager's own record may be among those that changed.
        if (!nextOpen) void queryClient.refetchQueries({ queryKey: eventPageQuery(eventId).queryKey, stale: true })
      }}
    >
      <DialogTrigger render={<Button size="sm" />}>
        <ClipboardCheck aria-hidden="true" />
        {t(readOnly ? "viewAttendance" : "manageAttendance")}
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
        </DialogHeader>
        {query.isError ? (
          <p role="alert">{t("loadFailed")}</p>
        ) : !query.data ? (
          <div className="space-y-3" aria-busy="true">
            {[0, 1, 2, 3].map((n) => (
              <Skeleton key={n} className="h-10 w-full" />
            ))}
          </div>
        ) : members.length === 0 ? (
          <p className="text-muted-foreground">{t("empty")}</p>
        ) : (
          <div className="space-y-4">
            <p className="text-muted-foreground text-sm">
              {t("recordedCount", { recorded: members.filter((m) => m.status !== null).length, total: members.length })}
            </p>
            {canViewResponses && responses.isError ? (
              <p className="text-muted-foreground text-xs" role="status">
                {responseLabels("loadFailed")}
              </p>
            ) : null}
            {voices.map((voice) => (
              <section key={voice ?? "ungrouped"} className="space-y-2">
                {voices.length > 1 || voice ? <h3 className="font-medium">{voice ?? t("ungrouped")}</h3> : null}
                <ul className="divide-y">
                  {members
                    .filter((m) => m.voice === voice)
                    .map((member) => (
                      <AttendanceMember
                        key={member.userId}
                        eventId={eventId}
                        member={member}
                        canEdit={query.data.canEdit}
                        responseMismatch={differingResponse(member.status, answers.get(member.userId))}
                      />
                    ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function AttendanceMember({
  eventId,
  member,
  canEdit,
  responseMismatch
}: {
  eventId: string
  member: EventAttendanceRoster["members"][number]
  canEdit: boolean
  responseMismatch: ReturnType<typeof differingResponse>
}) {
  const t = useTranslations("Events.attendance")
  const errorMessage = useEventErrorMessage()
  const save = useMutation(recordAttendanceMutation)
  const answers = useTranslations("Events.answers")
  const status = save.isPending ? save.variables.input.status : member.status
  const statuses = ["Present", "Absent", "Excused"] as const
  function set(status: Extract<EventAttendanceInput, { kind: "management" }>["status"]) {
    save.mutate({ eventId, input: { kind: "management", subjectId: member.userId, status } })
  }
  return (
    <li className="py-2 flex flex-wrap items-center justify-between gap-2">
      <div>
        <p className="font-medium text-sm">{member.name}</p>
        <p className="text-xs text-muted-foreground">
          {member.status ? t(member.selfReported ? "selfReported" : "staffRecorded") : t("unknown")}
        </p>
        {responseMismatch ? (
          <p className="flex items-center gap-1 text-xs font-medium text-warning">
            <CircleAlert className="size-3.5" aria-hidden="true" />
            {t("responseMismatch", { answer: answers(responseMismatch) })}
          </p>
        ) : null}
      </div>
      <div className="flex gap-1 flex-wrap">
        {statuses.map((option) => (
          <Button
            key={option}
            type="button"
            variant={status === option ? "default" : "outline"}
            size="sm"
            aria-pressed={status === option}
            disabled={!canEdit}
            onClick={() => set(option)}
          >
            {t(option)}
          </Button>
        ))}
      </div>
      {save.isError ? <FieldError className="w-full">{errorMessage(save.error.kind)}</FieldError> : null}
    </li>
  )
}
