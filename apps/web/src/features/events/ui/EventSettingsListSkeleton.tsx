import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { Card } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"

/** Locations and absence reasons share the same settings list layout. */
export function EventSettingsListSkeleton({ title, description }: { title: string; description: string }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8" aria-busy="true">
      <div className="flex flex-col gap-2">
        <PageBreadcrumb />
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl font-semibold">{title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          </div>
          <Skeleton className="h-9 w-32 rounded-full" aria-hidden="true" />
        </div>
      </div>
      <Card className="gap-0 divide-y py-0" aria-hidden="true">
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <div className="flex min-w-0 flex-col gap-1">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-4 w-24" />
            </div>
            <div className="flex gap-1">
              <Skeleton className="h-8 w-16 rounded-full" />
              <Skeleton className="h-8 w-16 rounded-full" />
            </div>
          </div>
        ))}
      </Card>
      <Skeleton className="h-8 w-36 rounded-full" aria-hidden="true" />
    </main>
  )
}
