import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import { Skeleton } from "@/shared/ui/base/skeleton"

export function Information({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <div className="min-w-0 flex-1 space-y-0.5 pt-0.5 break-words">{children}</div>
    </div>
  )
}

export function InformationSkeleton() {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <Skeleton className="size-10 shrink-0 rounded-2xl" />
      <div className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
        <Skeleton className="h-5 w-3/4 max-w-40" />
        <Skeleton className="h-4 w-1/2 max-w-24" />
      </div>
    </div>
  )
}
