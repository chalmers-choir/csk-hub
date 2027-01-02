import type { RichTextDocument } from "@csk-hub/shared/features/rich-text/document"
import type { ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { documentReferences, referenceKey } from "./labels"
import { useReferenceNames } from "./queries"

/** Do not display a body with unresolved mentions or partially populated internal-link cards. */
export function DocumentReferenceGate({ document, children }: { document: RichTextDocument; children: ReactNode }) {
  const t = useTranslations("References")
  const targets = documentReferences(document, globalThis.location?.origin ?? "", true)
  const names = useReferenceNames(targets)
  if (targets.some((target) => !names.has(referenceKey(target))))
    return (
      <div data-document-references-loading="" role="status" aria-label={t("loading")} className="space-y-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    )
  return children
}
