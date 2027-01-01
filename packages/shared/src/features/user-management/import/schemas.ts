import Papa from "papaparse"

export const MAX_IMPORT_USERS = 50
export const MAX_IMPORT_FILE_SIZE_BYTES = 1_000_000

const REQUIRED_COLUMNS = ["name", "email"] as const

/** What a file may also say about each person. A blank cell says nothing. */
export const OPTIONAL_IMPORT_COLUMNS = ["membership", "joinedAt", "section"] as const

export type OptionalImportColumn = (typeof OPTIONAL_IMPORT_COLUMNS)[number]
export type ImportColumn = (typeof REQUIRED_COLUMNS)[number] | OptionalImportColumn

/** One person as the file has them, before anything is checked. */
export type ImportRow = Record<ImportColumn, string> & { row: number }
export type ImportCsvError = "parse-failed" | "empty" | "columns" | "no-users" | "too-many-users"

/** Reads the rows of an import, and which optional columns the file has. */
export function parseUserCsv(
  text: string
): { rows: ImportRow[]; optionalColumns: OptionalImportColumn[] } | { error: ImportCsvError } {
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" })
  if (parsed.errors.length > 0) return { error: "parse-failed" }

  const [header, ...dataRows] = parsed.data
  if (!header) return { error: "empty" }

  const normalizedHeader = header.map((value) => value.trim().toLowerCase())
  const indexOf = (column: ImportColumn) => normalizedHeader.indexOf(column.toLowerCase())
  if (REQUIRED_COLUMNS.some((column) => indexOf(column) === -1)) return { error: "columns" }
  if (dataRows.length === 0) return { error: "no-users" }
  if (dataRows.length > MAX_IMPORT_USERS) return { error: "too-many-users" }

  return {
    rows: dataRows.map((values, index) => {
      const cell = (column: ImportColumn) => values[indexOf(column)]?.trim() ?? ""
      return {
        row: index + 2,
        name: cell("name"),
        email: cell("email"),
        membership: cell("membership"),
        joinedAt: cell("joinedAt"),
        section: cell("section")
      }
    }),
    optionalColumns: OPTIONAL_IMPORT_COLUMNS.filter((column) => indexOf(column) !== -1)
  }
}
