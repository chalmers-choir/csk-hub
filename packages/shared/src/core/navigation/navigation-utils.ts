const INTERNAL_PATH_ORIGIN = "http://csk-hub.local"
const CSK_DOMAIN = "chalmerssangkor.se"

export function parseSafeInternalPath(path: string | undefined): string | undefined {
  if (
    !path?.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\") ||
    [...path].some((character) => {
      const code = character.charCodeAt(0)
      return code <= 0x1f || code === 0x7f
    })
  ) {
    return undefined
  }

  try {
    const url = new URL(path, INTERNAL_PATH_ORIGIN)
    if (url.origin !== INTERNAL_PATH_ORIGIN || url.pathname.startsWith("//")) return undefined
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return undefined
  }
}

/** A URL in another CSK application, all of which live under one domain. */
export function parseApplicationUrl(value: string | undefined): string | undefined {
  const url = value === undefined ? null : URL.parse(value)
  if (url?.protocol !== "https:" || url.port || url.username || url.password) return undefined
  const isCsk = url.hostname === CSK_DOMAIN || url.hostname.endsWith(`.${CSK_DOMAIN}`)
  return isCsk ? url.href : undefined
}
