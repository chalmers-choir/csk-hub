import { ContentPage } from "@/shared/layouts/ContentPage"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { InformationSkeleton } from "./Information"

export function EventPageScreenSkeleton() {
  return (
    <ContentPage busy>
      <div className="flex flex-col gap-5" aria-hidden="true">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-5 w-24 rounded-full" />
          <Skeleton className="h-9 w-2/3 sm:h-10" />
        </div>
        <Card size="sm" className="gap-0">
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <InformationSkeleton />
            <InformationSkeleton />
          </CardContent>
        </Card>
        <div className="flex flex-col gap-2 rounded-3xl border bg-card px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-3.5 w-24" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-8 w-16 rounded-full" />
            <Skeleton className="h-8 w-16 rounded-full" />
            <Skeleton className="h-8 w-20 rounded-full" />
          </div>
        </div>
        <div className="flex flex-col gap-3 px-1">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
        </div>
        <div className="flex flex-col gap-3 px-1">
          <Skeleton className="h-5 w-24" />
          <div className="grid gap-3 sm:grid-cols-2">
            <InformationSkeleton />
            <InformationSkeleton />
          </div>
        </div>
      </div>
    </ContentPage>
  )
}
