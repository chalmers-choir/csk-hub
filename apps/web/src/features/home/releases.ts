const published = [{ version: "0.6.0", date: "2026-12-20", key: "v0_6_0", notes: ["whatsNew", "localeFlags"] }] as const

export type Release = (typeof published)[number]

/** Newest first; the home page announces the first. Its copy is under `WhatsNew.releases.<key>`. */
export const releases: readonly [Release, ...Release[]] = published
