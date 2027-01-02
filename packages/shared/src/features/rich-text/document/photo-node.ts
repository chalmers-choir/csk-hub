import { Node } from "@tiptap/core"
import { photoUrl } from "../photo"

/** The photo in the editor's schema. Apart from the helpers, so that pages showing a photo don't load the editor. */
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
