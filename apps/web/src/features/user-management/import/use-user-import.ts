import {
  MAX_IMPORT_FILE_SIZE_BYTES,
  type OptionalImportColumn,
  parseUserCsv
} from "@csk-hub/shared/features/user-management/import/schemas"
import type { ChoirsRoster } from "@csk-hub/api-client"
import { normalizedEmailSchema } from "@csk-hub/shared/shared/schemas"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useRef, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { choirsRosterQuery } from "@/features/org-structure/queries"
import { type InvitationChoice, invitationStatusOf } from "../association/InvitationStatusField"
import { importUsersMutation } from "../mutations"
import { findExistingUserEmails } from "../queries"
import type { RowChange } from "./ImportPreviewTable"
import { checkRows, type PreviewRow } from "./preview-rows"

/** An import from the chosen file to its report: the rows as edited, checked, and sent. */
export function useUserImport() {
  const t = useTranslations("Members")
  const queryClient = useQueryClient()
  const [rows, setRows] = useState<PreviewRow[] | null>(null)
  const [optionalColumns, setOptionalColumns] = useState<OptionalImportColumn[]>([])
  const [choirs, setChoirs] = useState<ChoirsRoster["choirs"]>([])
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
      const emails = parsed.rows
        .map((row) => row.email)
        .filter((email) => normalizedEmailSchema.safeParse(email).success)
      const [existing, roster] = await Promise.all([
        findExistingUserEmails(emails),
        queryClient.query(choirsRosterQuery)
      ])
      if (request !== fileRequest.current) return
      setExistingEmails(new Set(existing))
      setChoirs(roster.choirs)
      setOptionalColumns(parsed.optionalColumns)
      setRows(parsed.rows.map((row) => ({ ...row, discarded: false })))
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

  const previewRows = rows && checkRows(rows, { existingEmails, choirs })
  const invitations = previewRows?.flatMap(({ invitation }) => invitation ?? []) ?? []

  return {
    associationStatus,
    setAssociationStatus,
    fileName,
    rows: previewRows,
    optionalColumns,
    readyCount: invitations.length,
    error: importUsers.isError ? t("importActionErrors.invalid-preview") : parseError,
    pending: importUsers.isPending,
    report: importUsers.data,
    chooseFile,
    updateRow,
    send: () =>
      importUsers.mutate({
        users: invitations,
        associationStatus: invitationStatusOf(associationStatus)
      }),
    /** Forgets what became of the last import. */
    resetReport: () => importUsers.reset(),
    clear
  }
}
