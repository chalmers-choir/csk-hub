import { Card, CardContent } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"

export function PostFormSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true">
      <Card size="sm">
        <CardContent className="flex flex-col gap-4">
          <Skeleton className="h-14 w-full" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-9 w-full" />
          </div>
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-48 w-full" />
          </div>
        </CardContent>
      </Card>
      <div className="flex justify-end gap-2 border-t pt-3">
        <Skeleton className="h-9 w-24 rounded-full" />
        <Skeleton className="h-9 w-20 rounded-full" />
      </div>
    </div>
  )
}
