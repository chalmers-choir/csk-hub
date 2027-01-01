import { familyOf, VOICE_DIVISIONS, VOICE_FAMILIES, type VoiceDivision } from "@csk-hub/shared/features/voice/model"
import type { ReactNode } from "react"
import { Badge } from "@/shared/ui/base/badge"
import { cn } from "@/shared/utils"

export function VoiceColumns({
  count,
  children
}: {
  count: (voice: VoiceDivision) => number
  children: (voice: VoiceDivision) => ReactNode
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {VOICE_DIVISIONS.map((voice) => (
        <section
          key={voice}
          aria-label={voice}
          className={cn("flex min-h-28 flex-col gap-2 rounded-2xl border p-4", count(voice) === 0 && "border-dashed")}
        >
          <div className="flex items-baseline justify-between">
            <h3 className="font-heading text-lg font-semibold">{voice}</h3>
            <span className="text-sm text-muted-foreground tabular-nums">{count(voice)}</span>
          </div>
          {children(voice)}
        </section>
      ))}
    </div>
  )
}

export function Balance({ voices }: { voices: VoiceDivision[] }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {VOICE_FAMILIES.map((family) => {
        const count = voices.filter((voice) => familyOf(voice) === family).length
        return (
          <li key={family}>
            <Badge variant={count === 0 ? "destructive" : "secondary"} className="tabular-nums">
              {`${family} ${count}`}
            </Badge>
          </li>
        )
      })}
    </ul>
  )
}
