import { useDebouncedValue } from "@tanstack/react-pacer/debouncer"
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query"
import { Link, useNavigate, useRouter } from "@tanstack/react-router"
import { ChevronRight, LayoutGrid, List } from "lucide-react"
import { useEffect, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { ContentPage } from "@/shared/layouts/content-page"
import { buttonVariants } from "@/shared/ui/base/button"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Input } from "@/shared/ui/base/input"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { choirColor } from "@/shared/ui/choir-colors"
import { MemberAvatar } from "@/shared/ui/member-avatar"
import { Reveal } from "@/shared/ui/Reveal"
import { InfiniteListEnd } from "@/shared/ui/InfiniteListEnd"
import { type DirectorySearch, directoryQuery } from "./queries"

function DirectoryAvatar({
  name,
  image,
  choirs,
  large
}: {
  name: string
  image: string | null
  choirs: string[]
  large: boolean
}) {
  const choirColors = [...new Set(choirs)].map(choirColor).filter((color) => color !== undefined)
  const gradient = choirColors.length
    ? `conic-gradient(${choirColors.map((color, index) => `${color} ${(index * 100) / choirColors.length}% ${((index + 1) * 100) / choirColors.length}%`).join(", ")})`
    : undefined
  return (
    <div className={large ? "self-center" : undefined}>
      <div className="rounded-full p-[3px]" style={{ background: gradient }}>
        <div
          className={
            large
              ? "rounded-full bg-background p-1 [&_[data-slot=avatar]]:size-24 sm:[&_[data-slot=avatar]]:size-32"
              : "rounded-full bg-background p-0.5"
          }
        >
          <MemberAvatar name={name} image={image} large={large} />
        </div>
      </div>
    </div>
  )
}

export function MemberDirectoryScreen({ search }: { search: DirectorySearch }) {
  const [searchInput, setSearchInput] = useState(search.query)
  const [searchQuery] = useDebouncedValue(searchInput.trim(), { wait: 250 })
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
    isPending,
    isError,
    refetch
  } = useInfiniteQuery({ ...directoryQuery({ query: searchQuery, page: 1 }), placeholderData: keepPreviousData })
  const members = data?.pages.flatMap((page) => page.items.map((member, order) => ({ member, order }))) ?? []
  const total = data?.pages[0]?.total
  const t = useTranslations("MemberProfiles")
  const [variant, setVariant] = useState<"A" | "B">("A")
  const navigate = useNavigate()
  const router = useRouter()
  useEffect(() => {
    // The directory stays mounted while a member's page opens. Changing the URL then would cancel that.
    if (router.latestLocation.pathname !== "/members") return
    if (searchQuery !== search.query) {
      void navigate({ to: "/members", search: { query: searchQuery || undefined }, replace: true, resetScroll: false })
    }
  }, [searchQuery, search.query, navigate, router])
  return (
    <ContentPage>
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-heading text-2xl font-semibold" aria-live="polite">
          {total === undefined ? t("directoryTitle") : t("directoryTitleWithCount", { count: total })}
        </h1>
        <div className="flex shrink-0 rounded-lg border border-border p-1" role="group" aria-label={t("viewMode")}>
          <button
            type="button"
            aria-label={t("rosterView")}
            title={t("rosterView")}
            aria-pressed={variant === "A"}
            onClick={() => setVariant("A")}
            className={
              variant === "A"
                ? "rounded-md bg-primary p-2 text-primary-foreground"
                : "rounded-md p-2 text-muted-foreground hover:bg-muted"
            }
          >
            <List className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={t("tileView")}
            title={t("tileView")}
            aria-pressed={variant === "B"}
            onClick={() => setVariant("B")}
            className={
              variant === "B"
                ? "rounded-md bg-primary p-2 text-primary-foreground"
                : "rounded-md p-2 text-muted-foreground hover:bg-muted"
            }
          >
            <LayoutGrid className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div>
        <label htmlFor="member-search" className="sr-only">
          {t("searchLabel")}
        </label>
        <Input
          id="member-search"
          name="query"
          type="search"
          maxLength={200}
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
          placeholder={t("searchPlaceholder")}
        />
      </div>
      {isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t("loadingMoreMembers")}
        </p>
      ) : isError && !data ? (
        <button type="button" className={buttonVariants({ variant: "outline" })} onClick={() => void refetch()}>
          {t("retryLoadingMembers")}
        </button>
      ) : members.length ? (
        <ul
          className={
            variant === "A" ? "divide-y divide-border border-y border-border" : "grid grid-cols-2 gap-3 sm:grid-cols-3"
          }
        >
          {members.map(({ member, order }) => (
            <li key={member.id}>
              <Reveal order={order} className="h-full">
                <Link
                  to="/members/$memberId"
                  params={{ memberId: member.id }}
                  className={
                    variant === "A"
                      ? "group flex items-center gap-4 py-2 outline-offset-4 hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
                      : "group flex min-h-full flex-col items-start gap-3 rounded-xl border border-border p-3 outline-offset-4 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring sm:aspect-square sm:p-4"
                  }
                >
                  <DirectoryAvatar
                    name={member.name}
                    image={member.image}
                    choirs={member.choirs.map((choir) => choir.name)}
                    large={variant === "B"}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <h2 className="font-heading text-lg font-semibold wrap-break-word">{member.name}</h2>
                      <ul className="flex flex-wrap gap-x-2 text-sm text-muted-foreground">
                        {member.choirs.map((choir) => (
                          <li key={choir.id}>{choir.section || choir.name}</li>
                        ))}
                      </ul>
                    </div>
                    {member.username ? (
                      <p className="text-sm text-muted-foreground">{t("username", { username: member.username })}</p>
                    ) : null}
                  </div>
                  {variant !== "B" ? (
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  ) : null}
                </Link>
              </Reveal>
            </li>
          ))}
        </ul>
      ) : (
        <Card>
          <CardContent className="py-6 text-center text-muted-foreground">
            {t(searchQuery ? "noResults" : "emptyDirectory")}
          </CardContent>
        </Card>
      )}
      <InfiniteListEnd
        key={searchQuery}
        hasNextPage={hasNextPage ?? false}
        isFetching={isFetching}
        isFetchingNextPage={isFetchingNextPage}
        isFetchNextPageError={isFetchNextPageError}
        fetchNextPage={fetchNextPage}
      />
    </ContentPage>
  )
}

export function MemberDirectorySkeleton() {
  return (
    <ContentPage busy>
      <div className="flex items-center justify-between gap-4">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-[42px] w-[74px] shrink-0 rounded-lg" />
      </div>
      <Skeleton className="h-9 w-full" />
      <div className="divide-y divide-border border-y border-border">
        {Array.from({ length: 8 }, (_, index) => (
          <div key={index} className="flex items-center gap-4 py-2">
            <Skeleton className="size-[66px] shrink-0 rounded-full" />
            <div className="min-w-0 flex-1">
              <Skeleton className="h-5 w-full max-w-48" />
              <Skeleton className="mt-2 h-4 w-24" />
            </div>
            <Skeleton className="size-4" />
          </div>
        ))}
      </div>
    </ContentPage>
  )
}
