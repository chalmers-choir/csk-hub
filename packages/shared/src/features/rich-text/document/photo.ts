import type { JSONContent } from "@tiptap/core"

export const MAX_INLINE_PHOTO_BYTES = 8 * 1024 * 1024
export const MAX_INLINE_PHOTO_BASE64_LENGTH = Math.ceil(MAX_INLINE_PHOTO_BYTES / 3) * 4
export const MAX_INLINE_PHOTOS = 10
const fileIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function photoUrl(fileId: unknown) {
  return typeof fileId === "string" && fileIdPattern.test(fileId) ? `/api/v1/content-photos/${fileId}` : null
}

export function photoIds(document: JSONContent | null | undefined): string[] {
  const ids: string[] = []
  function visit(node: JSONContent) {
    const fileId = node.attrs?.fileId
    if (node.type === "photo" && typeof fileId === "string" && photoUrl(fileId)) ids.push(fileId)
    node.content?.forEach(visit)
  }
  if (document) visit(document)
  return [...new Set(ids)]
}
