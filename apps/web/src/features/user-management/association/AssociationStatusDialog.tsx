import type { DeparturePreview } from "@csk-hub/api-client"
import { type PositionCode, positionCodeKey } from "@csk-hub/shared/core/org-structure"
import type { AssociationStatus } from "@csk-hub/shared/features/user-management/association"
import { ASSOCIATION_STATUS_VALUES } from "@csk-hub/shared/shared/enum-values"
import { useSelector } from "@tanstack/react-form"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { useAssociationStatusLabel } from "@/features/members/association-status"
import { useGroupLabel } from "@/features/org-structure/group-label"
import { useAppForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from "@/shared/ui/base/dialog"
import { FieldError, FieldGroup } from "@/shared/ui/base/field"
import { toast } from "@/shared/ui/base/toast"
import { changeAssociationStatusMutation } from "../mutations"
import { departurePreviewQuery } from "../queries"
import { choiceOf, type StatusChoice, statusOf } from "./status-choice"

const CHOICES: StatusChoice[] = [...ASSOCIATION_STATUS_VALUES, "none"]

type Props = {
  userId: string
  userName: string
  status: AssociationStatus | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** Changes a User's Association membership status, naming what departure ends before it does. */
export function AssociationStatusDialog({ open, onOpenChange, ...props }: Props) {
  const t = useTranslations("Members.association")

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] min-h-0 overflow-y-auto overscroll-contain">
        <DialogHeader>
          <DialogTitle>{t("title", { memberName: props.userName })}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so every opening starts from the current status. */}
        {open ? <StatusForm {...props} onClose={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function StatusForm({
  userId,
  userName,
  status: current,
  onClose
}: Omit<Props, "open" | "onOpenChange"> & { onClose: () => void }) {
  const t = useTranslations("Members.association")
  const errors = useTranslations("Members.memberActionErrors")
  const common = useTranslations("Common")
  const statusLabel = useAssociationStatusLabel()
  const change = useMutation(changeAssociationStatusMutation)
  const form = useAppForm({
    defaultValues: { status: choiceOf(current) },
    onSubmit: ({ value }) =>
      change.mutate(
        { userId, status: statusOf(value.status) },
        {
          onSuccess: () => {
            toast.add({ type: "success", title: t("saved"), description: statusLabel(statusOf(value.status)) })
            onClose()
          }
        }
      )
  })
  const chosen = useSelector(form.store, (state) => state.values.status)
  const departs = chosen === "former" && current !== "former"
  const preview = useQuery({ ...departurePreviewQuery(userId), enabled: departs })

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
      className="space-y-6"
    >
      <FieldGroup>
        <form.AppField name="status">
          {(field) => (
            <field.SelectField
              label={t("status")}
              options={CHOICES.map((choice) => ({ value: choice, label: statusLabel(statusOf(choice)) }))}
            />
          )}
        </form.AppField>
        {departs ? (
          preview.data ? (
            <Departure preview={preview.data} userName={userName} />
          ) : (
            <p className="text-sm text-muted-foreground" role="status">
              {preview.isError ? t("previewFailed") : t("previewLoading")}
            </p>
          )
        ) : null}
        <FieldError>
          {change.error ? errors(change.error.kind === "user-not-found" ? "userNotFound" : "unavailable") : undefined}
        </FieldError>
      </FieldGroup>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          variant={departs ? "destructive" : "default"}
          disabled={change.isPending || (departs && !preview.data)}
        >
          {change.isPending ? t("saving") : departs ? t("markFormer") : t("save")}
        </Button>
        <DialogClose render={<Button type="button" variant="ghost" />}>{common("cancel")}</DialogClose>
      </div>
    </form>
  )
}

function Departure({ preview, userName }: { preview: DeparturePreview; userName: string }) {
  const t = useTranslations("Members.association")
  const positions = useTranslations("Groups.positionLabels")
  const groupLabel = useGroupLabel()
  const format = useFormatter()
  const day = (date: string) => format.dateTime(new Date(`${date}T12:00:00Z`), { dateStyle: "medium" })
  const items = [
    ...preview.appointments.map((appointment) => ({
      id: appointment.id,
      outcome: appointment.outcome,
      startDate: appointment.startDate,
      label: t("positionIn", {
        position: positions(positionCodeKey(appointment.positionCode as PositionCode)),
        context: groupLabel(appointment.context)
      })
    })),
    ...preview.memberships.map((membership) => ({
      id: membership.id,
      outcome: membership.outcome,
      startDate: membership.startDate,
      label: groupLabel(membership.group)
    }))
  ]
  const ending = items.filter(({ outcome }) => outcome === "end")
  const cancelled = items.filter(({ outcome }) => outcome === "cancel")

  return (
    <div className="space-y-3 rounded-2xl border p-4 text-sm">
      <p>{t("departureSummary", { memberName: userName })}</p>
      {items.length === 0 ? (
        <p className="text-muted-foreground">{t("nothingEnds", { memberName: userName })}</p>
      ) : null}
      {ending.length > 0 ? (
        <section>
          <h3 className="font-medium">{t("endsToday")}</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {ending.map((item) => (
              <li key={item.id}>{t("since", { label: item.label, date: day(item.startDate) })}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {cancelled.length > 0 ? (
        <section>
          <h3 className="font-medium">{t("cancelled")}</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {cancelled.map((item) => (
              <li key={item.id}>{t("from", { label: item.label, date: day(item.startDate) })}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {preview.keepsAdminRole ? <p className="font-medium">{t("keepsAdmin", { memberName: userName })}</p> : null}
      <p className="text-muted-foreground">{t("historyKept")}</p>
    </div>
  )
}
