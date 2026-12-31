import { useTranslations } from "@/core/i18n/translations"
import type { ImportReport } from "../mutations"

/** How many are ready to invite, then how many were. */
export function ImportSummary({ readyCount, report }: { readyCount: number; report: ImportReport | undefined }) {
  const t = useTranslations("Members")
  return (
    <div>
      <p className="font-medium">{report ? t("importReport") : t("invitesReady", { count: readyCount })}</p>
      <p className="text-muted-foreground">
        {report
          ? t("importSummary", {
              sent: report.created.length,
              emailFailed: report.emailFailed.length,
              failed: report.failed.length
            })
          : t("editRows")}
      </p>
    </div>
  )
}
