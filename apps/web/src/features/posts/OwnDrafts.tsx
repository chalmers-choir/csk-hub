import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/shared/ui/base/dialog"
import { PostTime } from "./PostTime"
import { ownDraftsQuery } from "./queries"

/** The reader's own unpublished Posts, and the Recalled Group Posts they manage. Nobody else's. */
export function OwnDrafts() {
  const t = useTranslations("Posts")
  const { data: drafts } = useSuspenseQuery(ownDraftsQuery())
  if (drafts.length === 0) return null

  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>{t("yourDrafts")}</DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("unpublishedPosts")}</DialogTitle>
        </DialogHeader>
        <ul className="flex flex-col divide-y rounded-xl border">
          {drafts.map((draft) => (
            <li key={draft.id}>
              <Link
                to="/news/$postId/edit"
                params={{ postId: draft.id }}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
              >
                <span className="font-medium break-words">
                  {draft.title}
                  {draft.recalled ? <span className="ml-2 text-sm text-muted-foreground">{t("recalled")}</span> : null}
                </span>
                <span className="text-sm text-muted-foreground">
                  {t("draftSaved")} <PostTime date={draft.savedAt} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  )
}
