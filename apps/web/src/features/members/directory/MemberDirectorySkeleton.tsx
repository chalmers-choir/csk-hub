import { ContentPage } from "@/shared/layouts/ContentPage"
import { ListToolbar } from "@/shared/layouts/ListToolbar"
import { ElasticList } from "@/shared/ui/ElasticList"
import { Skeleton } from "@/shared/ui/base/skeleton"

export function MemberDirectorySkeleton() {
  return (
    <ContentPage busy>
      <ElasticList>
        <ListToolbar>
          <div className="flex items-center justify-between gap-4">
            <Skeleton className="h-8 w-44" />
            <Skeleton className="h-[42px] w-[74px] shrink-0 rounded-lg" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-9 flex-1" />
            <Skeleton className="h-9 w-16 shrink-0 rounded-3xl" />
          </div>
        </ListToolbar>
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
      </ElasticList>
    </ContentPage>
  )
}
