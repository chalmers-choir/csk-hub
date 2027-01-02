/**
 * How long a main list, count or the caller's capabilities are shown without reading them again, so a page that was
 * just preloaded opens without repeating its requests. Live updates and the app's own writes still refresh them at
 * once; any other change, such as a new role, shows on the first visit after this time.
 */
export const BRIEFLY_FRESH = 30_000
