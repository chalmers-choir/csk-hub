import {
  type ImportUserRow,
  MAX_IMPORT_FILE_SIZE_BYTES,
  parseUserCsv,
  validateImportUser
} from "@csk-hub/shared/features/user-management/import/schemas"
import { normalizedEmailSchema } from "@csk-hub/shared/shared/schemas"
import { useMutation } from "@tanstack/react-query"
import { useRef, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useValidationMessage } from "@/core/i18n/validation-errors"
import { InputField } from "@/shared/forms/fields"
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
import { Input } from "@/shared/ui/base/input"
import { Spinner } from "@/shared/ui/base/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/shared/ui/base/table"
import { type InvitationChoice, InvitationStatusField, invitationStatusOf } from "../association/InvitationStatusField"
import { importUsersMutation } from "../mutations"
import { findExistingUserEmails } from "../queries"

type PreviewRow = ImportUserRow & { discarded: boolean; error?: string }

export function ImportUsersDialog() {
  const t = useTranslations("Members")
  const common = useTranslations("Common")
  const ui = useTranslations("Ui")
  const validationMessage = useValidationMessage()
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<PreviewRow[] | null>(null)
  const [parseError, setParseError] = useState<string>()
  const [fileName, setFileName] = useState("")
  const [existingEmails, setExistingEmails] = useState<Set<string>>(new Set())
  const [associationStatus, setAssociationStatus] = useState<InvitationChoice>("active")
  const importUsers = useMutation(importUsersMutation)
  const pending = importUsers.isPending
  const report = importUsers.data
  const formRef = useRef<HTMLFormElement>(null)
  const fileRequest = useRef(0)

  function validateRows(rows: PreviewRow[], existingEmails: Set<string>): PreviewRow[] {
    const emails = new Set<string>()
    return rows.map((row) => {
      if (row.discarded) return { ...row, error: undefined }
      const result = validateImportUser(row)
      if (!result.success) return { ...row, error: result.error }
      if (existingEmails.has(result.user.email)) return { ...row, error: "email-exists" }
      if (emails.has(result.user.email)) return { ...row, error: "email-repeated" }
      emails.add(result.user.email)
      return { ...row, error: undefined }
    })
  }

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

  function updateRow(rowNumber: number, change: Partial<Pick<PreviewRow, "name" | "email" | "discarded">>) {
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
    importUsers.mutate({
      users: readyRows.map(({ row, name, email }) => ({ row, name, email })),
      associationStatus: invitationStatusOf(associationStatus)
    })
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
    setAssociationStatus("active")
  }

  const error = importUsers.isError ? t("importActionErrors.invalid-preview") : parseError
  const previewRows = rows && validateRows(rows, existingEmails)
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
            <InvitationStatusField
              value={associationStatus}
              onChange={setAssociationStatus}
              disabled={pending || Boolean(report)}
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
              <div className="max-h-80 overflow-y-auto rounded-2xl border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("row")}</TableHead>
                      <TableHead>{common("name")}</TableHead>
                      <TableHead>{common("email")}</TableHead>
                      <TableHead>{common("status")}</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {previewRows.map((user) => {
                      const failure = report ? report.failed.find((item) => item.row === user.row) : undefined
                      const result = report
                        ? report.created.some((item) => item.row === user.row)
                          ? { label: t("sent"), className: "text-green-700 dark:text-green-400" }
                          : report.emailFailed.some((item) => item.row === user.row)
                            ? {
                                label: t("createdInviteNotSent"),
                                className: "text-yellow-600 dark:text-yellow-400"
                              }
                            : failure
                              ? {
                                  label: t(`importRowErrors.${failure.error}`),
                                  className: "text-destructive"
                                }
                              : null
                        : null

                      return (
                        <TableRow key={user.row} className={user.discarded ? "opacity-50" : undefined}>
                          <TableCell>{user.row}</TableCell>
                          <TableCell>
                            <Input
                              value={user.name}
                              disabled={pending || user.discarded || Boolean(report)}
                              onChange={(event) => updateRow(user.row, { name: event.target.value })}
                            />
                          </TableCell>
                          <TableCell>
                            <Input
                              value={user.email}
                              disabled={pending || user.discarded || Boolean(report)}
                              onChange={(event) => updateRow(user.row, { email: event.target.value })}
                            />
                          </TableCell>
                          <TableCell
                            className={
                              result
                                ? result.className
                                : user.error
                                  ? "text-destructive"
                                  : user.discarded
                                    ? "text-muted-foreground"
                                    : "text-green-700 dark:text-green-400"
                            }
                          >
                            {user.discarded
                              ? t("discarded")
                              : (result?.label ??
                                (user.error
                                  ? user.error === "email-exists"
                                    ? t("emailExists")
                                    : user.error === "email-repeated"
                                      ? t("emailRepeated")
                                      : validationMessage(user.error)
                                  : t("ready")))}
                          </TableCell>
                          <TableCell className="text-right">
                            {!report ? (
                              <Button
                                type="button"
                                size="xs"
                                variant={user.discarded ? "outline" : "ghost"}
                                onClick={() => updateRow(user.row, { discarded: !user.discarded })}
                              >
                                {user.discarded ? t("restore") : t("discard")}
                              </Button>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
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
