import { ContentPage } from "@/shared/layouts/ContentPage"
import { ListToolbar } from "@/shared/layouts/ListToolbar"
import { Card, CardContent, CardHeader } from "@/shared/ui/base/card"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { NewsHeader, type NewsScope } from "./NewsHeader"

export function NewsScreenSkeleton({ scope = "personal" }: { scope?: NewsScope } = {}) {
  return (
    <ContentPage busy stickyToolbar>
      <ListToolbar>
        <NewsHeader scope={scope}>
          <Skeleton className="size-8 rounded-full" />
        </NewsHeader>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 flex-1" />
          <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
        </div>
      </ListToolbar>
      <div className="flex flex-col gap-3">
        {Array.from({ length: 3 }, (_, index) => (
          <Card key={index} size="sm" className="gap-2">
            <CardHeader className="gap-2">
              <div className="flex items-center gap-2">
                <Skeleton className="size-6 rounded-full" />
                <Skeleton className="h-3 w-40" />
              </div>
              <Skeleton className="h-5 w-2/3" />
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
            </CardContent>
          </Card>
        ))}
      </div>
    </ContentPage>
  )
}
