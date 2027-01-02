import { photoIds } from "@csk-hub/shared/features/rich-text/document"
import type { AuthorizationActor } from "@/core/authz"
import type { Database } from "@/core/db"
import { getEditablePost } from "./compose/reads"
import { postAccess } from "./http/context"
import { getPublishedPost } from "./published"

export { getPostReadScope, publishedPostVisibility } from "./access"

export async function mayReadPostPhoto(database: Database, actor: AuthorizationActor, postId: string, fileId: string) {
  const access = postAccess(database, actor)
  const parent = (await getPublishedPost(access, postId)) ?? (await getEditablePost(access, postId))
  return !!parent && photoIds(parent.body).includes(fileId)
}
