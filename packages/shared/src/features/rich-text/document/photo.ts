import { Node, type JSONContent } from "@tiptap/core"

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

export const Photo = Node.create({
  name: "photo",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { fileId: { default: null }, alt: { default: "" } }
  },
  // Only Hub's own managed file ids can become a photo, including on paste.
  parseHTML() {
    return [
      {
        tag: "img[data-photo-id]",
        getAttrs: (element) => {
          const fileId = element.getAttribute("data-photo-id")
          return photoUrl(fileId) ? { fileId, alt: element.getAttribute("alt") ?? "" } : false
        }
      }
    ]
  },
  renderHTML({ node }) {
    const src = photoUrl(node.attrs.fileId)
    return ["img", { ...(src ? { src } : {}), "data-photo-id": node.attrs.fileId, alt: node.attrs.alt }]
  }
})
