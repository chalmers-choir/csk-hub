/**
 * URLs the server sends to people (email, push, CLI). The web app links with its route tree's typed
 * paths instead, so add a path here only when the API builds it.
 */
export const ROUTES = {
  home: "/",
  login: "/login",
  signInError: "/sign-in-error",
  oauthConsent: "/oauth/consent",
  activate: "/activate",
  privacy: "/privacy",
  activationFailed: "/activation-failed",
  resetPassword: "/reset-password",
  messages: "/messages",
  events: "/events",
  news: "/news"
} as const

/** A Conversation's page, which a new-message push opens. */
export function conversationPath(conversationId: string) {
  return `${ROUTES.messages}/${encodeURIComponent(conversationId)}`
}

/** An Event's page, which a promotion push opens. */
export function eventPath(eventId: string) {
  return `${ROUTES.events}/${encodeURIComponent(eventId)}`
}

/** A Post's permalink, which a new-Post push opens. */
export function postPath(postId: string) {
  return `${ROUTES.news}/${encodeURIComponent(postId)}`
}
