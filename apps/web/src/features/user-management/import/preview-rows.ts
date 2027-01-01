import { type ImportInvitation, readInvitation } from "@csk-hub/shared/features/user-management/import/invitation"
import type {
  ImportColumn,
  ImportRow,
  OptionalImportColumn
} from "@csk-hub/shared/features/user-management/import/schemas"
import type { ImportReport } from "../mutations"

/** A row of the file as the Admin edits it before anyone is invited. */
export type PreviewRow = ImportRow & { discarded: boolean }

/** Each row with its invitation, or why there is none: not valid, already a User, or repeating an address further up. */
export type CheckedRow = PreviewRow & { invitation?: ImportInvitation; error?: string }

export type RowChange = Partial<Pick<PreviewRow, ImportColumn | "discarded">>

export type ImportPreviewProps = {
  rows: CheckedRow[]
  optionalColumns: OptionalImportColumn[]
  report: ImportReport | undefined
  pending: boolean
  onChange: (row: number, change: RowChange) => void
}

export function checkRows(
  rows: PreviewRow[],
  { existingEmails, choirs }: { existingEmails: Set<string>; choirs: Parameters<typeof readInvitation>[1] }
): CheckedRow[] {
  const emails = new Set<string>()

  return rows.map(({ discarded, ...row }) => {
    if (discarded) return { ...row, discarded }

    const result = readInvitation(row, choirs)
    if ("error" in result) return { ...row, discarded, error: result.error }

    const { email } = result.invitation
    if (existingEmails.has(email)) return { ...row, discarded, error: "email-exists" }
    if (emails.has(email)) return { ...row, discarded, error: "email-repeated" }

    emails.add(email)
    return { ...row, discarded, invitation: result.invitation }
  })
}
