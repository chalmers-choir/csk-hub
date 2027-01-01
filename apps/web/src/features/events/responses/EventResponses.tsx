import { type AssociationStatus, expectedToRespond } from "@csk-hub/shared/features/user-management/association"
import { useQuery } from "@tanstack/react-query"
import { ListChecks } from "lucide-react"
import { useId, useState } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { AssociationStatusBadge } from "@/features/members/association-status"
import { Badge } from "@/shared/ui/base/badge"
import { Button } from "@/shared/ui/base/button"
import { Checkbox } from "@/shared/ui/base/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/shared/ui/base/dialog"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/base/table"
import { eventResponsesQuery, type EventResponsesView } from "../queries"

/** Answers are read independently of the Event editor. */
export function EventResponsesDialog({ eventId, secondary }: { eventId: string; secondary: boolean }) {
  const t = useTranslations("Events.responses")
  const [open, setOpen] = useState(false)
  const [includePassive, setIncludePassive] = useState(false)
  const [includeFormer, setIncludeFormer] = useState(false)
  const query = useQuery({ ...eventResponsesQuery(eventId), enabled: open })
  const isMissing = (status: AssociationStatus) =>
    query.data?.allExpected === false &&
    query.data.notAnswered.some(({ associationStatus }) => associationStatus === status)
  const notAnswered =
    query.data?.notAnswered.filter(
      ({ associationStatus }) =>
        query.data.allExpected ||
        expectedToRespond(associationStatus) ||
        (includePassive && associationStatus === "passive") ||
        (includeFormer && associationStatus === "former")
    ) ?? []
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button type="button" variant={secondary ? "outline" : "default"} size="sm" />}>
        <ListChecks aria-hidden="true" />
        {t("viewResponses")}
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          {query.data && !query.isError ? (
            <DialogDescription>
              {t("counts", { ...query.data.counts, notAnswered: notAnswered.length })}
            </DialogDescription>
          ) : null}
        </DialogHeader>
        {query.isError ? (
          <p role="alert" className="text-sm text-muted-foreground">
            {t("loadFailed")}
          </p>
        ) : query.data ? (
          <>
            <div className="flex flex-wrap gap-4 text-sm empty:hidden">
              {isMissing("passive") ? (
                <IncludeStatus label={t("includePassive")} checked={includePassive} onChange={setIncludePassive} />
              ) : null}
              {isMissing("former") ? (
                <IncludeStatus label={t("includeFormer")} checked={includeFormer} onChange={setIncludeFormer} />
              ) : null}
            </div>
            <EventResponses view={{ ...query.data, notAnswered }} />
          </>
        ) : (
          <div className="flex flex-col gap-3" aria-busy="true">
            <span className="sr-only">{t("loading")}</span>
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="grid grid-cols-3 gap-3">
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-5 w-full" />
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function IncludeStatus({
  label,
  checked,
  onChange
}: {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const id = useId()
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={onChange} />
      <label htmlFor={id}>{label}</label>
    </div>
  )
}

function EventResponses({ view }: { view: EventResponsesView }) {
  const t = useTranslations("Events.responses")
  const answers = useTranslations("Events.answers")
  const respond = useTranslations("Events.respond")
  const format = useFormatter()
  const rows = [
    ...view.responses.map((response, index) => ({
      key: response.userId ?? `erased-${index}`,
      name: response.name ?? t("erased"),
      associationStatus: response.associationStatus,
      response
    })),
    ...view.notAnswered.map(({ id, name, associationStatus }) => ({ key: id, name, associationStatus, response: null }))
  ].sort((a, b) => a.name.localeCompare(b.name, "sv"))
  if (!rows.length) return <p className="text-sm text-muted-foreground">{t("none")}</p>
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("member")}</TableHead>
          <TableHead>{t("answer")}</TableHead>
          <TableHead>{t("answeredAt")}</TableHead>
          <TableHead>{t("reason")}</TableHead>
          <TableHead>{t("comment")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ key, name, response, associationStatus }) => (
          <TableRow key={key}>
            <TableCell className="font-medium">
              <span className="flex flex-wrap items-center gap-2">
                {name}
                {!expectedToRespond(associationStatus) ? <AssociationStatusBadge status={associationStatus} /> : null}
              </span>
            </TableCell>
            <TableCell>
              <Badge variant={response ? "secondary" : "outline"}>
                {response ? answers(response.answer) : respond("notAnsweredYet")}
              </Badge>
            </TableCell>
            <TableCell>
              {response ? (
                <div className="flex flex-wrap items-center gap-1">
                  <time dateTime={response.respondedAt.toISOString()}>
                    {format.dateTime(response.respondedAt, { dateStyle: "medium", timeStyle: "short" })}
                  </time>
                  {response.late ? <Badge variant="destructive">{t("late")}</Badge> : null}
                </div>
              ) : null}
            </TableCell>
            <TableCell className="max-w-48 whitespace-normal break-words">
              {response?.reasonLabel ?? response?.reasonText}
            </TableCell>
            <TableCell className="max-w-48 whitespace-normal break-words">{response?.comment}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
