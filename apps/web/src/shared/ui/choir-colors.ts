const choirColors: Record<string, string | undefined> = { KK: "#2563eb", DK: "#eab308", MK: "#16a34a" }

/** Colours used consistently for the three CSK choirs; other groups have no assigned colour. */
export function choirColor(choir: string | null | undefined): string | undefined {
  return choir ? choirColors[choir] : undefined
}
