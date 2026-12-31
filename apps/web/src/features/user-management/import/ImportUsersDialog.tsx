import { MAX_IMPORT_FILE_SIZE_BYTES, parseUserCsv } from "@csk-hub/shared/features/user-management/import/schemas"
import { normalizedEmailSchema } from "@csk-hub/shared/shared/schemas"
import { useMutation } from "@tanstack/react-query"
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
import { importUsersMutation } from "../mutations"
import { findExistingUserEmails } from "../queries"
import { ImportPreviewTable, type RowChange } from "./ImportPreviewTable"
import { checkRows, type PreviewRow } from "./preview-rows"

export function ImportUsersDialog() {
  const t = useTranslations("Members")
  const ui = useTranslations("Ui")
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<PreviewRow[] | null>(null)
  const [parseError, setParseError] = useState<string>()
  const [fileName, setFileName] = useState("")
  const [existingEmails, setExistingEmails] = useState<Set<string>>(new Set())
  const importUsers = useMutation(importUsersMutation)
  const pending = importUsers.isPending
  const report = importUsers.data
  const formRef = useRef<HTMLFormElement>(null)
  const fileRequest = useRef(0)

  async function chooseFile(file: File | undefined) {
    const request = ++fileRequest.current
    importUsers.reset()
    setRows(null)
    setParseError(undefined)
    setFileName(file?.name ?? "")
    if (!file) return
    if (!file.name.toLowerCase().endsWith(".csv")) return setParseError(t("csvExtensionRequired"))
    if (file.size > MAX_IMPORT_FILE_SIZE_BYTES) return setParseError(t("csvTooLarge"))
    try {
      const parsed = parseUserCsv(await file.text())
      if (request !== fileRequest.current) return
      if ("error" in parsed) return setParseError(t(`csvParseErrors.${parsed.error}`))
      const sourceRows = [...parsed.rows, ...parsed.skipped].sort((left, right) => left.row - right.row)
      const emails = sourceRows
        .map((row) => row.email)
        .filter((email) => normalizedEmailSchema.safeParse(email).success)
      const existing = new Set(await findExistingUserEmails(emails))
      if (request !== fileRequest.current) return
      setExistingEmails(existing)
      setRows(sourceRows.map(({ row, name, email }) => ({ row, name, email, discarded: false })))
    } catch {
      if (request === fileRequest.current) setParseError(t("importActionErrors.invalid-preview"))
    }
  }

  function updateRow(rowNumber: number, change: RowChange) {
    setRows((current) => current?.map((row) => (row.row === rowNumber ? { ...row, ...change } : row)) ?? null)
    if (change.email && normalizedEmailSchema.safeParse(change.email).success) {
      const request = fileRequest.current
      void findExistingUserEmails([change.email])
        .then((matches) => {
          if (matches.length === 0 || request !== fileRequest.current) return
          setExistingEmails((current) => new Set([...current, ...matches]))
        })
        .catch(() => undefined)
    }
  }

  function submit() {
    importUsers.mutate(readyRows.map(({ row, name, email }) => ({ row, name, email })))
  }

  function changeOpen(nextOpen: boolean) {
    if (pending) return
    setOpen(nextOpen)
    if (nextOpen) return importUsers.reset()
    fileRequest.current++
    formRef.current?.reset()
    setFileName("")
    setRows(null)
    setParseError(undefined)
    setExistingEmails(new Set())
  }

  const error = importUsers.isError ? t("importActionErrors.invalid-preview") : parseError
  const previewRows = rows && checkRows(rows, existingEmails)
  const readyRows = previewRows?.filter((row) => !row.discarded && !row.error) ?? []
  const canConfirm = readyRows.length > 0 && !pending && !report

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger
        render={
          <Button type="button" variant="outline">
            {t("importUsers")}
          </Button>
        }
      />
      <DialogContent className="max-h-[min(90vh,48rem)] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{t("importUsers")}</DialogTitle>
          <DialogDescription>{t("importDescription")}</DialogDescription>
        </DialogHeader>
        <form ref={formRef} action={submit} className="space-y-6">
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
            <FieldError>{error}</FieldError>
          </FieldGroup>
          {previewRows ? (
            <div className="space-y-3 text-sm">
              <div>
                {report ? (
                  <>
                    <p className="font-medium">{t("importReport")}</p>
                    <p className="text-muted-foreground">
                      {t("importSummary", {
                        sent: report.created.length,
                        emailFailed: report.emailFailed.length,
                        failed: report.failed.length
                      })}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-medium">{t("invitesReady", { count: readyRows.length })}</p>
                    <p className="text-muted-foreground">{t("editRows")}</p>
                  </>
                )}
              </div>
              <ImportPreviewTable rows={previewRows} report={report} pending={pending} onChange={updateRow} />
            </div>
          ) : null}
          {report ? (
            <Button type="button" onClick={() => changeOpen(false)}>
              {ui("close")}
            </Button>
          ) : (
            <Button type="submit" disabled={!canConfirm}>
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
