import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { OverviewCard, OverviewList, overviewLinkClassName, overviewRowClassName } from "@/shared/layouts/OverviewCard"
import { PostByline } from "./PostByline"
import { latestPostsQuery } from "./queries"

export function LatestPostsCard() {
  const { data: posts } = useSuspenseQuery(latestPostsQuery)
  const t = useTranslations("HomePage.news")

  return (
    <OverviewCard
      title={t("title")}
      action={
        <Link to="/news" className={overviewLinkClassName}>
          {t("seeAll")}
        </Link>
      }
    >
      {posts.length ? (
        <OverviewList>
          {posts.map((post) => (
            <li key={post.id}>
              <Link
                to="/news/$postId"
                params={{ postId: post.id }}
                className={`${overviewRowClassName} flex-col gap-0.5`}
              >
                <span className="font-medium break-words">{post.title}</span>
                <span className="text-sm text-muted-foreground">
                  <PostByline {...post} editedAt={null} />
                </span>
              </Link>
            </li>
          ))}
        </OverviewList>
      ) : (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      )}
    </OverviewCard>
  )
}
