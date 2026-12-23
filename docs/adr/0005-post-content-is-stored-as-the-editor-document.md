---
status: accepted
---

# Post content is stored as the editor's document

Store the Tiptap document as ProseMirror JSON in a `jsonb` column. Markdown would
require every supported node to survive a round trip between the editor and storage.
HTML would tie stored content to one rendering. The document format keeps the editor
and storage aligned and lets readers render the same content for different surfaces.

The API validates submitted content against the shared Post document schema. The web
app renders the stored document with Tiptap's static renderer. Editing and reading
share a prose stylesheet and rendering parity tests. Full-text search extracts text
nodes into an indexed, generated `tsvector` using Swedish stemming. See the
[rich-text guide](../../apps/web/src/features/rich-text/README.md).
