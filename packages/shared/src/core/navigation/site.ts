/**
 * URLs the server sends to people (email, push, CLI). The web app links with its route tree's typed
 * paths instead, so add a path here only when the API builds it.
 */
export const ROUTES = {
  home: "/",
  login: "/login",
  signInError: "/sign-in-error",
  oauthConsent: "/oauth/consent",
  privacy: "/privacy",
  resetPassword: "/reset-password",
  messages: "/messages",
  news: "/news"
} as const

/** A Conversation's page, which a new-message push opens. */
export function conversationPath(conversationId: string) {
  return `${ROUTES.messages}/${encodeURIComponent(conversationId)}`
}

/** A Post's permalink, which a new-Post push opens. */
export function postPath(postId: string) {
  return `${ROUTES.news}/${encodeURIComponent(postId)}`
}

/** A managed member picture is a versioned URL, never an arbitrary external image. */
const avatarPathPattern =
  /^\/api\/v1\/members\/([A-Za-z0-9_-]+)\/avatar\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/

export function avatarUrl(origin: string, memberId: string, fileId: string) {
  return `${origin}/api/v1/members/${memberId}/avatar/${fileId}`
}

export function avatarFileId(image: string | null | undefined, memberId?: string, origin?: string) {
  if (!image) return null
  try {
    const url = new URL(image)
    if (url.protocol !== "https:" && url.protocol !== "http:") return null
    const match = avatarPathPattern.exec(url.pathname)
    if (!match || (memberId !== undefined && match[1] !== memberId) || (origin !== undefined && url.origin !== origin))
      return null
    return image === avatarUrl(url.origin, match[1], match[2]) ? match[2] : null
  } catch {
    return null
  }
}
