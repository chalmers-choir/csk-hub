import { useSuspenseQuery } from "@tanstack/react-query"
import { linkOptions, useNavigate } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { discardDraftMutation } from "../mutations"
import { editPublishedPostMutation, saveDraftMutation } from "./save-post"
import { PostTime } from "../PostTime"
import { editablePostQuery } from "../queries"
import { PostForm } from "./PostForm"
import { PostFormSkeleton } from "./PostFormSkeleton"
import { useComposeOptions } from "./post-address"

/** Someone else's draft, and a Post the reader may not change, look like no Post at all. */
export function EditPostScreen({ postId }: { postId: string }) {
  const t = useTranslations("Posts")
  const {
    data: { post, options }
  } = useSuspenseQuery(editablePostQuery(postId))
  const composeOptions = useComposeOptions()(options)
  const navigate = useNavigate()
  const draft = post.state === "draft"
  const title = post.recalled ? t("editRecalled") : draft ? t("editDraft") : t("editPublished")

  return (
    <ContentPage>
      <PostForm
        key={post.id}
        mutation={draft ? saveDraftMutation(post.id) : editPublishedPostMutation(post.id)}
        // A publish, or a change readers see at once, opens the Post; a saved draft stays open.
        onSaved={(_saved, publish) =>
          !draft || publish ? navigate({ to: "/news/$postId", params: { postId: post.id } }) : undefined
        }
        stage={post.recalled ? "recalled" : post.state}
        canPublish={!draft || post.permissions.publish}
        discard={post.permissions.discard ? { mutation: discardDraftMutation(post.id) } : undefined}
        header={
          <div>
            <h1 className="font-heading text-2xl font-semibold">{title}</h1>
            {draft ? (
              <p className="mt-1 text-xs text-muted-foreground">
                {t("draftSaved")} <PostTime date={post.savedAt} withTime />
                {post.recalled ? (
                  <>
                    {" "}
                    {t("bylineSeparator")} {t("recalledDescription")}
                  </>
                ) : null}
              </p>
            ) : null}
          </div>
        }
        options={composeOptions}
        initial={post}
        unsaved={{ slot: post.id, version: String(post.revision) }}
        cancel={
          draft ? linkOptions({ to: "/news" }) : linkOptions({ to: "/news/$postId", params: { postId: post.id } })
        }
      />
    </ContentPage>
  )
}

export function EditPostScreenSkeleton() {
  return (
    <ContentPage busy>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72" />
      </div>
      <PostFormSkeleton />
    </ContentPage>
  )
}
