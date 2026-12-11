import { useDebouncedValue } from "@tanstack/react-pacer/debouncer"
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query"
import { Link, useNavigate, useRouter } from "@tanstack/react-router"
import { ChevronRight, LayoutGrid, List } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { buttonVariants } from "@/shared/ui/base/button"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Input } from "@/shared/ui/base/input"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { MemberAvatar } from "@/shared/ui/member-avatar"
import { AssociationStatusBadge } from "./association-status"
import { DirectorySearchButton, DirectorySearchForm } from "./DirectorySearchButton"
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
  const colors: Record<string, string> = { KK: "#2563eb", DK: "#eab308", MK: "#16a34a" }
  const choirColors = [...new Set(choirs)].map((choir) => colors[choir]).filter(Boolean)
  const gradient = choirColors.length
    ? `conic-gradient(${choirColors.map((color, index) => `${color} ${(index * 100) / choirColors.length}% ${((index + 1) * 100) / choirColors.length}%`).join(", ")})`
    : undefined
  return (
    <div className={large ? "self-center" : undefined}>
      <div className="rounded-full p-[3px]" style={{ background: gradient }}>
        <div
          className={
            large ? "rounded-full bg-background p-1 [&_[data-slot=avatar]]:size-32" : "rounded-full bg-background p-0.5"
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
  const { data, fetchNextPage, hasNextPage, isFetching, isFetchNextPageError, isPending, isError, refetch } =
    useInfiniteQuery({ ...directoryQuery({ query: searchQuery, page: 1 }), placeholderData: keepPreviousData })
  const members = data?.pages.flatMap((page) => page.items) ?? []
  const total = data?.pages[0]?.total ?? 0
  const loadMoreRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = loadMoreRef.current
    if (!element || !hasNextPage || isFetching || isFetchNextPageError) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) void fetchNextPage()
      },
      // `rootMargin` counts while the window scrolls, `scrollMargin` inside a scrolling pane (`PageScroller`).
      { rootMargin: "300px", scrollMargin: "300px" }
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [fetchNextPage, hasNextPage, isFetching, isFetchNextPageError])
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
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6">
      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-widest text-muted-foreground">{t("association")}</p>
        <h1 className="font-heading text-3xl font-semibold">{t("directoryTitle")}</h1>
        <p className="mt-2 text-muted-foreground">{t("directoryDescription")}</p>
      </div>
      <div>
        <label htmlFor="member-search" className="mb-2 block text-sm font-medium">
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
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground" role="status">
          {t("memberCount", { count: total })}
        </p>
        <div className="flex rounded-lg border border-border p-1" role="group" aria-label={t("viewMode")}>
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
            variant === "A"
              ? "divide-y divide-border border-y border-border"
              : "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
          }
        >
          {members.map((member) => (
            <li key={member.id}>
              <Link
                to="/members/$memberId"
                params={{ memberId: member.id }}
                className={
                  variant === "A"
                    ? "group flex items-center gap-4 py-2 outline-offset-4 hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
                    : "group flex min-h-full flex-col items-start gap-3 rounded-xl border border-border p-4 outline-offset-4 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring sm:aspect-square"
                }
              >
                <Card className="h-full min-h-40">
                  <CardContent className="flex items-start gap-4">
                    <MemberAvatar name={member.name} image={member.image} />
                    <div className="min-w-0">
                      <h2 className="font-heading font-semibold wrap-break-word">{member.name}</h2>
                      {member.associationStatus === "passive" || member.associationStatus === "former" ? (
                        <AssociationStatusBadge status={member.associationStatus} className="mt-1" />
                      ) : null}
                      <p className="mt-1 min-h-4 text-xs text-muted-foreground wrap-break-word">
                        {member.username ? t("username", { username: member.username }) : null}
                      </p>
                      <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
                        {member.choirs.map((choir) => (
                          <li key={choir.id}>
                            {choir.section
                              ? t("choirSection", { choir: choir.name, section: choir.section })
                              : choir.name}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </CardContent>
                </Card>
              </Link>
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
      {hasNextPage ? (
        <div ref={loadMoreRef} className="flex justify-center py-4" role="status">
          {isFetchNextPageError ? (
            <button
              type="button"
              className={buttonVariants({ variant: "outline" })}
              onClick={() => void fetchNextPage()}
            >
              {t("retryLoadingMembers")}
            </button>
          ) : isFetching ? (
            t("loadingMoreMembers")
          ) : null}
        </div>
      ) : null}
    </main>
  )
}

export function MemberDirectorySkeleton() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6" aria-busy="true">
      <div>
        <Skeleton className="mb-2 h-4 w-28" />
        <Skeleton className="h-9 w-44" />
        <Skeleton className="mt-2 h-6 w-full max-w-md" />
      </div>
      <div>
        <Skeleton className="mb-2 h-5 w-28" />
        <Skeleton className="h-9 w-full" />
      </div>
      <div className="flex items-center justify-between">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-10 w-18 rounded-lg" />
      </div>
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
    </main>
  )
}
