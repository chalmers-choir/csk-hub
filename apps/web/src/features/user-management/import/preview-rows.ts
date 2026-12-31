import { type ImportUserRow, validateImportUser } from "@csk-hub/shared/features/user-management/import/schemas"

/** A row of the file as the Admin edits it before anyone is invited. */
export type PreviewRow = ImportUserRow & { discarded: boolean; error?: string }

/** Marks each row that can't be invited: not valid, already a User, or repeating an address further up. */
export function checkRows(rows: PreviewRow[], existingEmails: Set<string>): PreviewRow[] {
  const emails = new Set<string>()

  return rows.map((row) => {
    if (row.discarded) return { ...row, error: undefined }

    const result = validateImportUser(row)
    if (!result.success) return { ...row, error: result.error }

    const { email } = result.user
    if (existingEmails.has(email)) return { ...row, error: "email-exists" }
    if (emails.has(email)) return { ...row, error: "email-repeated" }

    emails.add(email)
    return { ...row, error: undefined }
  })
}
