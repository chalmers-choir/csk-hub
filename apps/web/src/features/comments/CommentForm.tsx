import { COMMENT_MAX_LENGTH } from "@csk-hub/shared/shared/comments"
import { useTranslations } from "@/core/i18n/translations"
import { ReferenceTextField } from "@/features/references/editor"
import { useAppForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import { parentReference } from "./discussion-context"
import type { Parent } from "./queries"

export function CommentForm({
  path,
  initialText,
  failed,
  submit,
  close
}: {
  path: Parent
  initialText: string
  failed: boolean
  submit: (value: string) => void
  close: () => void
}) {
  const t = useTranslations("Discussion")
  const form = useAppForm({
    defaultValues: { text: initialText },
    onSubmit: ({ value }) => {
      if (value.text.trim()) submit(value.text.trim())
    }
  })
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void form.handleSubmit()
      }}
    >
      <form.Field name="text">
        {(field) => (
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">{t("editLabel")}</span>
            <ReferenceTextField
              aria-label={t("editLabel")}
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              maxLength={COMMENT_MAX_LENGTH}
              showNotificationHint={false}
              exclude={parentReference(path)}
              className="min-h-20 max-h-40 overflow-y-auto rounded-xl"
            />
          </div>
        )}
      </form.Field>
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {t("error")}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={close}>
          {t("cancel")}
        </Button>
        <form.Subscribe selector={(state) => state.values.text.trim().length === 0}>
          {(empty) => (
            <Button type="submit" disabled={empty}>
              {t("save")}
            </Button>
          )}
        </form.Subscribe>
      </div>
    </form>
  )
}
