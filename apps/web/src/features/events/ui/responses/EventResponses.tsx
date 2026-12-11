import { expectedToRespond } from "@csk-hub/shared/features/user-management/association"
import { useId, useState } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { AssociationStatusBadge } from "@/features/members/association-status"
import { Badge } from "@/shared/ui/base/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/base/table"
import type { EventEditor } from "../../queries"

/** Read-only, so a Cancelled Event keeps showing what was answered. Only Admins get the view. */
export function EventResponses({ view }: { view: NonNullable<EventEditor["responses"]> }) {
  const t = useTranslations("Events.responses")
  const answers = useTranslations("Events.answers")
  const format = useFormatter()
  const id = useId()
  const [includePassive, setIncludePassive] = useState(false)
  const [includeFormer, setIncludeFormer] = useState(false)
  // Nobody waits for a Passive or Former member's Response, so they are left out unless asked for.
  const notAnswered = view.notAnswered.filter(
    ({ associationStatus }) =>
      expectedToRespond(associationStatus) ||
      (associationStatus === "passive" && includePassive) ||
      (associationStatus === "former" && includeFormer)
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("counts", { ...view.counts, notAnswered: notAnswered.length })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {view.responses.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("none")}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("member")}</TableHead>
                <TableHead>{t("answer")}</TableHead>
                <TableHead>{t("reason")}</TableHead>
                <TableHead>{t("comment")}</TableHead>
                <TableHead>{t("answeredAt")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {view.responses.map((response, index) => (
                // Erased Users have no id, so the row's place is the key.
                <TableRow key={response.userId ?? `erased-${index}`}>
                  <TableCell className="font-medium">
                    <span className="flex flex-wrap items-center gap-2">
                      {response.name ?? t("erased")}
                      {expectedToRespond(response.associationStatus) ? null : (
                        <AssociationStatusBadge status={response.associationStatus} />
                      )}
                    </span>
                  </TableCell>
                  <TableCell>{answers(response.answer)}</TableCell>
                  <TableCell className="whitespace-normal">{response.reasonLabel ?? response.reasonText}</TableCell>
                  <TableCell className="whitespace-normal">{response.comment}</TableCell>
                  <TableCell>
                    <span className="flex flex-wrap items-center gap-2">
                      <time dateTime={response.respondedAt.toISOString()}>
                        {format.dateTime(response.respondedAt, { dateStyle: "medium", timeStyle: "short" })}
                      </time>
                      {response.late ? <Badge variant="destructive">{t("late")}</Badge> : null}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">{t("notAnsweredTitle", { count: notAnswered.length })}</h3>
          <div className="flex flex-wrap gap-4 text-sm">
            <label htmlFor={`${id}-passive`} className="flex items-center gap-2">
              <Checkbox id={`${id}-passive`} checked={includePassive} onCheckedChange={setIncludePassive} />
              {t("includePassive")}
            </label>
            <label htmlFor={`${id}-former`} className="flex items-center gap-2">
              <Checkbox id={`${id}-former`} checked={includeFormer} onCheckedChange={setIncludeFormer} />
              {t("includeFormer")}
            </label>
          </div>
          {notAnswered.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("everyoneAnswered")}</p>
          ) : (
            <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
              {notAnswered.map((person) => (
                <li key={person.id} className="flex items-center gap-1.5">
                  {person.name}
                  {expectedToRespond(person.associationStatus) ? null : (
                    <AssociationStatusBadge status={person.associationStatus} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </CardContent>
    </Card>
  )
}
