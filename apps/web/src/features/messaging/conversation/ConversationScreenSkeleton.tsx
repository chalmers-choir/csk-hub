import { ChevronLeftIcon } from "lucide-react"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { cn } from "@/shared/utils"
import {
  composerClass,
  floatingClass,
  paneClass,
  screenClass,
  timelineTopClass,
  titlePillClass,
  topBarClass
} from "./layout-classes"

export function ConversationScreenSkeleton() {
  return (
    <section className={screenClass} data-full-screen="" aria-busy="true">
      <div data-conversation-top-bar="" className={topBarClass}>
        <div className={cn(floatingClass, "flex size-10 items-center justify-center md:hidden")} aria-hidden="true">
          <ChevronLeftIcon className="size-5 text-muted-foreground" />
        </div>
        <div className={cn(titlePillClass, "max-md:col-start-2 max-md:justify-self-center")} aria-hidden="true">
          <Skeleton className="size-6 shrink-0 rounded-full" />
          <Skeleton className="h-3.5 w-24 rounded-md md:h-4 md:w-36" />
        </div>
      </div>
      <div className={cn(paneClass, "relative overflow-hidden", timelineTopClass)} aria-hidden="true">
        <div className="mt-auto flex min-h-0 flex-col justify-end gap-3 pb-4">
          <div className="my-3 flex items-center gap-3">
            <span className="h-px flex-1 bg-border" />
            <Skeleton className="h-3 w-28 rounded-md" />
            <span className="h-px flex-1 bg-border" />
          </div>
          <Skeleton className="h-10 w-2/5 max-w-56 shrink-0 self-start rounded-2xl" />
          <Skeleton className="h-14 w-3/4 max-w-sm shrink-0 self-end rounded-2xl bg-primary/15" />
          <Skeleton className="h-10 w-1/2 max-w-64 shrink-0 self-start rounded-2xl" />
          <Skeleton className="h-16 w-4/5 max-w-sm shrink-0 self-start rounded-2xl" />
          <Skeleton className="h-10 w-2/5 max-w-56 shrink-0 self-end rounded-2xl bg-primary/15" />
          <Skeleton className="h-10 w-1/2 max-w-64 shrink-0 self-start rounded-2xl" />
        </div>
      </div>
      <div className={composerClass} aria-hidden="true">
        <div className="relative h-16 w-full rounded-2xl bg-input/50 max-md:h-11 max-md:rounded-[1.375rem]">
          <Skeleton className="absolute top-3.5 left-3 h-3 w-28 rounded-md" />
          <Skeleton className="absolute right-3 bottom-3 size-8 rounded-full bg-primary/20 max-md:right-1.5 max-md:bottom-1.5" />
        </div>
      </div>
    </section>
  )
}
