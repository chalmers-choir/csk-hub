/**
 * For a private picture whose address always stands for the same picture. The browser may show it for a minute before
 * it asks again, and asks at once after another account signs in.
 */
export const pictureCaching = { "Cache-Control": "private, max-age=60", Vary: "Cookie" }

/** Whether the browser already has the picture with this ETag. A proxy may have marked it as weak. */
export function alreadyHas(ifNoneMatch: string | undefined, etag: string) {
  return ifNoneMatch?.split(",").some((known) => known.trim().replace(/^W\//, "") === etag) ?? false
}
