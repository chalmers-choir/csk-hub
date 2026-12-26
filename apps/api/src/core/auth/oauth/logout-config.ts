/** The explicit deployment allowlist is a separate trust boundary from user-editable client settings. */
export function readLogoutOrigins(value: string | undefined): ReadonlySet<string> {
  const origins = new Set<string>()
  for (const item of (value ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)) {
    const url = URL.parse(item)
    if (
      !url ||
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.origin !== item ||
      url.hostname === "localhost" ||
      /^[\d.]+$/.test(url.hostname) ||
      url.hostname.startsWith("[")
    )
      throw new Error("OIDC_BACKCHANNEL_LOGOUT_ORIGINS must contain bare HTTPS DNS origins")
    origins.add(url.origin)
  }
  return origins
}

export function isTrustedLogoutUri(
  uri: string,
  redirectUris: readonly string[],
  allowed: ReadonlySet<string>
): boolean {
  const url = URL.parse(uri)
  return Boolean(
    url &&
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash &&
    url.pathname !== "/" &&
    allowed.has(url.origin) &&
    redirectUris.some((redirect) => URL.parse(redirect)?.origin === url.origin)
  )
}
