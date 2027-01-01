import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"

/** A draft can be saved or published; a published Post can only be saved as it is. */
export type PostStage = "draft" | "published" | "recalled"

/**
 * Pressing Enter in the title submits through the first button, so for a draft that is
 * Save draft: publishing only ever happens from the Publish button itself.
 */
export function SubmitButtons({
  stage,
  canPublish,
  pending,
  pendingIntent
}: {
  stage: PostStage
  canPublish: boolean
  pending: boolean
  pendingIntent: "draft" | "publish" | undefined
}) {
  const t = useTranslations("Posts")

  if (stage === "published") {
    return (
      <Button type="submit" disabled={pending}>
        {pending ? t("savingChanges") : t("saveChanges")}
      </Button>
    )
  }

  return (
    <>
      <Button type="submit" name="intent" value="draft" variant="outline" disabled={pending}>
        {pendingIntent === "draft" ? t("savingDraft") : t(stage === "recalled" ? "saveRecalled" : "saveDraft")}
      </Button>
      {canPublish ? (
        <Button type="submit" name="intent" value="publish" disabled={pending}>
          {pendingIntent === "publish" ? t("publishing") : t("publish")}
        </Button>
      ) : null}
    </>
  )
}
