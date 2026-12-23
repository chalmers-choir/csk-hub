import type { ReactNode } from "react"
import { cn } from "@/shared/utils"

export function CenteredPage({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main
      className={cn(
        "mx-auto flex min-h-svh w-full flex-col",
        wide ? "max-w-6xl px-5 py-6 sm:px-8" : "max-w-sm justify-center px-4 py-8"
      )}
    >
      <div className="flex flex-col gap-6">{children}</div>
    </main>
  )
}
