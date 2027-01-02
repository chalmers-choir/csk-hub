# Rich text

The editor, the stored document and the reader for rich text, as one feature. It owns
Tiptap: extension configuration, the editor's lifecycle and shortcuts, the toolbar, the
static renderer and the prose stylesheet. A consumer owns two things only — which
features its documents may contain, and the column the document goes in.

```
packages/shared/src/features/rich-text/
  document/   what a document may contain, and how an untrusted one is normalised   (no React)
apps/web/src/features/rich-text/
  editor/     the writing surface: editor, toolbar, editing affordances
  view/       the reading surface: the static renderer
  prose/      the shared prose wrapper and stylesheet both surfaces draw inside
```

## Consuming it

```ts
// Which features the documents may contain. Base nodes are always included.
export const postDocument = createDocumentSchema([richText.headings([2, 3]), richText.emphasis, richText.lists])

// Writing: the editor emits the document as JSON into a form field.
<RichTextEditor schema={postDocument} name="body" labelledBy={labelId} placeholder={t("bodyPlaceholder")} />

// Writing, while keeping a copy elsewhere — say, so a reload does not lose it.
<RichTextEditor {...props} onChange={(document) => keep(document)} />

// Receiving: never store what the browser sent; store what the schema makes of it.
const document = postDocument.parse(formData.get("body"))   // RichTextDocument | null

// Reading, from `@/features/rich-text/view`.
<RichTextContent document={row.body} />

// Reading inside something that is itself a link, such as a feed card.
<RichTextContent document={row.body} linksAsText />
```

`parse` and `normalize` are the boundary. They drop nodes, marks and attributes outside
the schema, move a heading to the nearest allowed level, strip a link whose destination
is unsafe, and return `null` for a document the schema could not have produced or one
with nothing to read. The editor never makes such a document, so `null` means the input
came from somewhere else, and the form should say so rather than repair it.

`@/features/rich-text/view` draws a stored document with Tiptap's static renderer and never
imports the editor, so a page that only reads stays free of the editor's code. Import the
editor from `@/features/rich-text` only on pages that write.

## Adding a feature

A feature is a node or a mark. Adding one touches three lists and one stylesheet, and
nothing in any consumer until the consumer opts in:

1. **`document/features.ts`** (in `packages/shared`) — add a group to `richText`, configured the way every
   consumer gets it. Keep the Tiptap version pinned exactly with the rest.
2. **`view/rich-text-content.tsx`** — add an entry to `nodeMapping` or `markMapping`. The
   mapping is an allowlist: a node without one keeps its words and loses its markup, so a
   forgotten entry degrades quietly rather than failing loudly. Never hand anything to
   `dangerouslySetInnerHTML`.
3. **`editor/rich-text-toolbar.tsx`** — add a control if the feature is hard to type.
   Show it only when `editor.schema` has the node, as the others do.
4. **`prose/rich-text-prose.css`** — style it once. The editor keeps its content one level
   deeper, inside ProseMirror's own element, so block-level selectors name both levels;
   the declarations behind the two selectors must never become two copies.
5. **`view/rendering-parity.test.tsx`** — add a row. It renders the same document through
   the editor's DOM spec and the static renderer and compares the element names, so a
   missing step 2 fails here rather than in front of a reader. Element names are all it
   compares; an attribute that changes how the node looks, like a table cell's `align`,
   needs its own assertion there.

An extension that only changes editing behaviour — undo, a drop cursor, a keymap — adds
nothing to the document and goes in `editor/editing-affordances.ts` instead.
`exit-empty-heading.ts` is the worked example.

## Things worth knowing

**The editor mounts after the first render.** Tiptap creates its editor in an effect
(`immediatelyRender: false`), so `RichTextEditor` draws an empty frame until then and a
consumer needs no `<Suspense>` of its own around it. The hidden form field sits outside
the editor and carries `defaultValue` from the first paint.

**One link rule, not two.** `safeLinkHref` is both the editor's `isAllowedUri` and the
normaliser's check, so a link that survives typing survives publication. Tiptap's
`protocols` option would not do: it *adds* to Tiptap's defaults rather than replacing
them, which would let `ftp:` or `tel:` autolink in the editor and then vanish on the way
into the column.

**A hard break is not a node here.** `Shift+Enter` would store a `<br>`, widening the
stored vocabulary past what a consumer opted in to, so `HardBreak` is deliberately out of
`baseFeatures`. Enter for a new paragraph is the whole of the line-breaking story.

**Attributes are pruned to what the node declares.** A pasted `style` or `onclick`
never reaches the column. If a new node needs an attribute checked rather than merely
declared, add a rule to `attributeRules` in `document/document-schema.ts` (in `packages/shared`) — heading
levels and link hrefs are the two existing ones.

**Decoration is not document.** Anything Tiptap draws through ProseMirror decorations
— syntax highlighting, say — has no server-side counterpart and would need a second
implementation kept in step by hand. Plain nodes first; decoration is its own decision.

**Search reads the document in SQL.** The posts schema's generated `body_search` column
extracts text nodes with `jsonb_path_query_array(body, 'strict $.**.text')`. A new node
whose words live anywhere but `text` nodes is invisible to it.

## References

`features/references` draws links to Hub's own content, in documents and in Messages.

- **A Post or an Event** is an ordinary link. Type `/events/` or `/posts/` while writing a document or Message to find readable content by title or date. The stored document contains only the canonical URL, never the title. The editor represents internal references as atomic inline nodes and converts them back to ordinary links when saving. Editors and message composers immediately display the selected title. Readers resolve its current title under their own permissions; long titles are shortened and custom link labels are preserved. Alone in its paragraph it becomes a live card, so one link per
  paragraph makes a list. Within a sentence it stays a link. Messages show a card for every such link.
- **A member** is the single character `@` linked to `/members/<id>#mention`. An editor that doesn't know mentions
  keeps the link, and a link with words of its own is never a mention. The username (or name when no username exists) is looked up when the document is
  shown, so it stays current and searching the text doesn't find it.
- **In a Message** mentions and internal links are atomic inline tokens in a plain-text editor. Mentions serialize to
  `@[<id>]` and links to their URL in the existing encrypted text. Any readable member may be mentioned; only
  current Conversation participants receive message notifications. No reference changes access. Backspace and Delete
  remove the entire reference in both editors.

`POST /references/resolve` returns only what the viewer may see. Anything else is left out without a reason: the link
stays as written, and the mention reads "Unknown member".

Ordinary `/members/<id>` links navigate within Hub and are not mentions; they do not send a mention notification.
