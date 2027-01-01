import { useRef, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { InputField } from "@/shared/forms/Fields"
import { Button } from "@/shared/ui/base/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/shared/ui/base/dialog"
import { FieldError, FieldGroup } from "@/shared/ui/base/field"
import { Spinner } from "@/shared/ui/base/spinner"
import { InvitationStatusField } from "../association/InvitationStatusField"
import { ImportPreviewTable } from "./ImportPreviewTable"
import { ImportSummary } from "./ImportSummary"
import { useUserImport } from "./use-user-import"

export function ImportUsersDialog() {
  const t = useTranslations("Members")
  const ui = useTranslations("Ui")
  const [open, setOpen] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const {
    associationStatus,
    setAssociationStatus,
    fileName,
    rows,
    optionalColumns,
    readyCount,
    error,
    pending,
    report,
    chooseFile,
    updateRow,
    send,
    resetReport,
    clear
  } = useUserImport()

  function changeOpen(nextOpen: boolean) {
    if (pending) return
    setOpen(nextOpen)
    if (nextOpen) return resetReport()
    formRef.current?.reset()
    clear()
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger
        render={
          <Button type="button" variant="outline">
            {t("importUsers")}
          </Button>
        }
      />
      <DialogContent className="max-h-[min(90vh,48rem)] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{t("importUsers")}</DialogTitle>
          <DialogDescription>{t("importDescription")}</DialogDescription>
        </DialogHeader>
        <form ref={formRef} action={send} className="min-w-0 space-y-6">
          <FieldGroup>
            <InputField
              label={t("csvFile")}
              name="file"
              type="file"
              accept=".csv,text/csv"
              disabled={pending}
              required
              onChange={(event) => void chooseFile(event.target.files?.[0])}
              description={fileName || t("csvColumns")}
            />
            <InvitationStatusField value={associationStatus} onChange={setAssociationStatus} />
            <FieldError>{error}</FieldError>
          </FieldGroup>
          {rows ? (
            <div className="space-y-3 text-sm">
              <ImportSummary readyCount={readyCount} report={report} />
              <ImportPreviewTable
                rows={rows}
                optionalColumns={optionalColumns}
                report={report}
                pending={pending}
                onChange={updateRow}
              />
            </div>
          ) : null}
          {report ? (
            <Button type="button" onClick={() => changeOpen(false)}>
              {ui("close")}
            </Button>
          ) : (
            <Button type="submit" disabled={readyCount === 0 || pending}>
              {pending ? (
                <>
                  <Spinner /> {t("sendingInvites")}
                </>
              ) : (
                t("confirmAndSendInvites")
              )}
            </Button>
          )}
        </form>
      </DialogContent>
    </Dialog>
  )
}
