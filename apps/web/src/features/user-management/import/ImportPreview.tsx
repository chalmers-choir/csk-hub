import { useIsMobile } from "@/shared/hooks/use-mobile"
import { ImportPreviewList } from "./ImportPreviewList"
import { ImportPreviewTable } from "./ImportPreviewTable"
import type { ImportPreviewProps } from "./preview-rows"

/** The rows to invite, editable until they are sent, then what became of each. */
export function ImportPreview(props: ImportPreviewProps) {
  return useIsMobile() ? <ImportPreviewList {...props} /> : <ImportPreviewTable {...props} />
}
