import { type InvitationChoice, invitationStatusOf } from "../association/InvitationStatusField"
import { MAX_IMPORT_FILE_SIZE_BYTES, parseUserCsv } from "@csk-hub/shared/features/user-management/import/schemas"
import { normalizedEmailSchema } from "@csk-hub/shared/shared/schemas"
import { useMutation } from "@tanstack/react-query"
import { useRef, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { importUsersMutation } from "../mutations"
import { findExistingUserEmails } from "../queries"
import type { RowChange } from "./ImportPreviewTable"
import { checkRows, type PreviewRow } from "./preview-rows"

/** An import from the chosen file to its report: the rows as edited, checked, and sent. */
export function useUserImport() {
  const t = useTranslations("Members")
  const [rows, setRows] = useState<PreviewRow[] | null>(null)
  const [parseError, setParseError] = useState<string>()
  const [fileName, setFileName] = useState("")
  const [existingEmails, setExistingEmails] = useState<Set<string>>(new Set())
  const [associationStatus, setAssociationStatus] = useState<InvitationChoice>("active")
  const importUsers = useMutation(importUsersMutation)
  // Counts the files chosen, so an answer about an earlier one is dropped.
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

  function clear() {
    fileRequest.current++
    setFileName("")
    setRows(null)
    setParseError(undefined)
    setExistingEmails(new Set())
    setAssociationStatus("active")
  }

  const previewRows = rows && checkRows(rows, existingEmails)
  const readyRows = previewRows?.filter((row) => !row.discarded && !row.error) ?? []

  return {
    associationStatus,
    setAssociationStatus,
    fileName,
    rows: previewRows,
    readyCount: readyRows.length,
    error: importUsers.isError ? t("importActionErrors.invalid-preview") : parseError,
    pending: importUsers.isPending,
    report: importUsers.data,
    chooseFile,
    updateRow,
    send: () =>
      importUsers.mutate({
        users: readyRows.map(({ row, name, email }) => ({ row, name, email })),
        associationStatus: invitationStatusOf(associationStatus)
      }),
    /** Forgets what became of the last import. */
    resetReport: () => importUsers.reset(),
    clear
  }
}
