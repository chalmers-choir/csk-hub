import { photoIds, photoUrl } from "@csk-hub/shared/features/rich-text/document/photo"
import { mentionLabel, referenceKey, shortReferenceTitle, useReferenceNames } from "@/features/references"
import { Link } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/base/card"
import { cn } from "@/shared/utils"
import { postPreview, postPreviewReferences } from "./post-preview"
import { PostAudience, useNamedTargets } from "./PostAudience"
import { PostByline } from "./PostByline"
import type { NewsFeedItem } from "./queries"

export function NewsCard({ entry }: { entry: NewsFeedItem }) {
  const t = useTranslations("Posts")
  const namedTargets = useNamedTargets()
  const origin = globalThis.location?.origin ?? ""
  const targets = postPreviewReferences(entry.body, origin)
  const names = useReferenceNames(targets)
  const pending = targets.some((target) => !names.has(referenceKey(target)))
  const tReferences = useTranslations("References")
  const photo = photoUrl(photoIds(entry.body)[0], "small")
  const preview = postPreview(
    entry.body,
    (id) => mentionLabel(names.get(referenceKey({ kind: "members", id })), tReferences("unknown")),
    (target) => {
      const name = names.get(referenceKey(target))
      return name ? shortReferenceTitle(name) : tReferences(target.kind)
    },
    origin
  )

  return (
    <Link to="/news/$postId" params={{ postId: entry.id }} className="group block focus-visible:outline-none">
      <Card
        size="sm"
        className="gap-2 transition-colors group-hover:bg-muted/50 dark:group-hover:bg-muted group-focus-visible:ring-2 group-focus-visible:ring-ring"
      >
        <CardHeader className="gap-1">
          <div className="flex flex-wrap items-start justify-between gap-2 text-xs text-muted-foreground">
            <PostByline {...entry} editedAt={null} compact />
            <PostAudience
              audienceAll={entry.audienceAll}
              className="ml-auto max-w-full justify-end"
              targets={namedTargets(entry.targets)}
            />
          </div>
          <CardTitle
            className={cn(
              "flex items-center gap-2 text-base leading-tight break-words",
              entry.unread && "font-semibold"
            )}
          >
            {entry.unread ? (
              <span
                role="img"
                aria-label={t("unread")}
                title={t("unread")}
                className="size-2.5 shrink-0 rounded-full bg-primary"
              />
            ) : null}
            <span className="min-w-0">{entry.title}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {pending ? (
            <div data-post-preview-loading="" role="status" aria-label={tReferences("loading")} className="space-y-1.5">
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-3/5" />
            </div>
          ) : preview ? (
            <p className="line-clamp-4 text-sm leading-relaxed break-words">{preview}</p>
          ) : null}
          {photo ? (
            // A fixed height, so that the cards below don't move when the photo arrives.
            <img src={photo} alt="" loading="lazy" className="h-48 w-full rounded-md object-contain object-left" />
          ) : null}
        </CardContent>
      </Card>
    </Link>
  )
}
