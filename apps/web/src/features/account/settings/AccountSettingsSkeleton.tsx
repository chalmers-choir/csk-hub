import { Card, CardContent } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"

export function AccountSettingsSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      <Skeleton className="h-9 w-full rounded-full" />
      <Card size="sm">
        <CardContent className="grid gap-3">
          <div className="flex items-center gap-3">
            <Skeleton className="size-16 shrink-0 rounded-full" />
            <div className="grid flex-1 gap-2">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-8 w-32 rounded-full" />
            </div>
          </div>
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-8 w-full" />
        </CardContent>
      </Card>
      <Card size="sm">
        <CardContent className="grid gap-3">
          <Skeleton className="h-5 w-28" />
          <div className="grid grid-cols-4 gap-2">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="h-10 rounded-xl" />
            ))}
          </div>
          <Skeleton className="ml-auto h-8 w-28 rounded-full" />
        </CardContent>
      </Card>
      <Card size="sm">
        <CardContent className="flex items-center justify-between gap-4">
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-9 w-44 rounded-full" />
        </CardContent>
      </Card>
      <Card size="sm">
        <CardContent className="flex items-center justify-between gap-4">
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-4 w-44" />
          </div>
          <Skeleton className="h-5 w-11 rounded-full" />
        </CardContent>
      </Card>
    </div>
  )
}
