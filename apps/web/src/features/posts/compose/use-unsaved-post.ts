import { audienceMembershipSchema, visibilitySchema } from "@csk-hub/shared/shared/visibility"
import { postTargetValuesSchema } from "@csk-hub/shared/features/posts/compose/schemas"
import { postDocument } from "@csk-hub/shared/features/posts/post-document"
import { useRef } from "react"
import { useUserUnsavedForm } from "@/core/auth/use-user-unsaved-form"
import type { RichTextDocument } from "@/features/rich-text"
import type { PostAddress } from "./post-address"

/** What the form holds, as the storage keeps it: the body is the editor's document as JSON. */
type StoredPost = { title: string; body: string | null } & Partial<PostAddress>

export type UnsavedPost = { title: string; body: RichTextDocument | undefined } & Partial<PostAddress>

function parseStoredPost(value: unknown): StoredPost | null {
  if (typeof value !== "object" || value === null) return null
  const { title, body, publisherGroupId, visibility, audienceAll, audienceMembership, includeFormer, targets } =
    value as Partial<StoredPost>
  if (typeof title !== "string") return null
  const parsedVisibility = visibilitySchema.safeParse(visibility)
  const parsedMembership = audienceMembershipSchema.safeParse(audienceMembership)
  const parsedTargets = postTargetValuesSchema.safeParse(targets)
  return {
    title,
    body: typeof body === "string" ? body : null,
    ...(publisherGroupId === null || typeof publisherGroupId === "string" ? { publisherGroupId } : {}),
    ...(parsedVisibility.success ? { visibility: parsedVisibility.data } : {}),
    ...(typeof audienceAll === "boolean" ? { audienceAll } : {}),
    ...(parsedMembership.success ? { audienceMembership: parsedMembership.data } : {}),
    ...(typeof includeFormer === "boolean" ? { includeFormer } : {}),
    ...(parsedTargets.success
      ? {
          targets: parsedTargets.data.map((target) => ({
            ...target,
            voiceCapability: target.voiceCapability ?? null,
            pastGroupType: target.pastGroupType ?? null,
            includesSitting: target.includesSitting ?? false
          }))
        }
      : {}),
    // Losing targets that can't be read must not leave a Post for everyone behind.
    ...(targets !== undefined && !parsedTargets.success ? { audienceAll: false, includeFormer: false } : {})
  }
}

/**
 * Keeps what has been typed into a Post form but not yet saved, so a reload or an
 * accidental navigation does not lose it.
 *
 * `slot` identifies the Post or the publisher of a new Post, and `version` the stored state the copy was made
 * from: a copy of an older version is thrown away rather than laid over newer content.
 * `initial` is what the form starts from without a copy. After a mount the hook may report
 * `restored`, which the form should start from instead. Call `changeTitle`/`changeBody` on
 * every edit, `saving` when the form submits, and `saveFailed` when the action hands the
 * form back an error. Render `LeaveUnsavedFormDialog` with `leaving`.
 */
export function useUnsavedPost({ slot, version, initial }: { slot: string; version: string; initial: UnsavedPost }) {
  const unsaved = useUserUnsavedForm({ storageKey: `post.${slot}`, version, parse: parseStoredPost })
  const latest = useRef<StoredPost | null>(null)

  const restored: UnsavedPost | null = unsaved.restored && {
    ...unsaved.restored,
    title: unsaved.restored.title,
    body: unsaved.restored.body ? (postDocument.parse(unsaved.restored.body) ?? undefined) : undefined
  }

  // The first edit copies the untouched field from the restored copy or `initial`, so the copy is always whole.
  const { title: initialTitle, body: initialBody, publisherGroupId, audienceAll, includeFormer, targets } = initial
  function change(values: Partial<StoredPost>) {
    const base = latest.current ??
      unsaved.restored ?? {
        title: initialTitle,
        body: initialBody ? JSON.stringify(initialBody) : null,
        ...(publisherGroupId !== undefined ? { publisherGroupId } : {}),
        ...(initial.visibility ? { visibility: initial.visibility } : {}),
        ...(audienceAll !== undefined ? { audienceAll } : {}),
        ...(initial.audienceMembership ? { audienceMembership: initial.audienceMembership } : {}),
        ...(includeFormer !== undefined ? { includeFormer } : {}),
        ...(targets ? { targets } : {})
      }
    latest.current = { ...base, ...values }
    unsaved.keep(latest.current)
  }

  function discard() {
    latest.current = null
    unsaved.discard()
  }

  function saved() {
    latest.current = null
    unsaved.saved()
    unsaved.discard()
  }

  return {
    saved,
    restored,
    changeTitle: (title: string) => change({ title }),
    changeBody: (body: RichTextDocument) => change({ body: JSON.stringify(body) }),
    changeAddress: (address: PostAddress) => change(address),
    saving: unsaved.saving,
    saveFailed: unsaved.saveFailed,
    discard,
    leaving: unsaved.leaving
  }
}
