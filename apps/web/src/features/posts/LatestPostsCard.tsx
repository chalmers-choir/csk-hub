import { localeNames } from "@csk-hub/shared/core/i18n/locales"
import { activeContentLocale } from "@/core/i18n/locale-cookie"
import { useSuspenseQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { OverviewCard, OverviewList, overviewLinkClassName, overviewRowClassName } from "@/shared/layouts/OverviewCard"
import { PostByline } from "./PostByline"
import { latestPostsQuery } from "./queries"

export function LatestPostsCard() {
  const { data: posts } = useSuspenseQuery(latestPostsQuery())
  const t = useTranslations("HomePage.news")
  const postText = useTranslations("Posts")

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
                <span lang={post.locale} className="font-medium break-words">
                  {post.title}
                </span>
                {post.locale !== activeContentLocale() ? (
                  <span className="text-xs text-muted-foreground">
                    {postText("originalFallback", { language: localeNames[post.locale] })}
                  </span>
                ) : null}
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
