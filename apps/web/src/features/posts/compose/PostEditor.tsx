import { POST_TITLE_MAX_LENGTH } from "@csk-hub/shared/features/posts/compose/schemas"
import { postDocument } from "@csk-hub/shared/features/posts/post-document"
import type { ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { RichTextEditor } from "@/features/rich-text"
import { useAppForm } from "@/shared/forms/Form"
import { Card, CardContent } from "@/shared/ui/base/card"
import { Field, FieldGroup, FieldTitle } from "@/shared/ui/base/field"
import type { PostFormFailure, PostFormValues } from "../mutations"
import { PostAddressFields } from "./PostAddressFields"
import type { PostComposeOptions } from "./post-address"
import type { useUnsavedPost } from "./use-unsaved-post"

const POST_BODY_LABEL_ID = "post-body-label"

function usePostForm(startFrom: PostFormValues, onSave: (values: PostFormValues, publish: boolean) => void) {
  return useAppForm({
    defaultValues: startFrom,
    onSubmitMeta: { publish: false },
    onSubmit: ({ value, meta }) => onSave(value, meta.publish)
  })
}

export function PostEditor({
  startFrom,
  onSave,
  children
}: {
  startFrom: PostFormValues
  onSave: (values: PostFormValues, publish: boolean) => void
  children: (form: ReturnType<typeof usePostForm>) => ReactNode
}) {
  const form = usePostForm(startFrom, onSave)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        // Pressing Enter in the title submits through the first button, which keeps a draft.
        const submitter = (event.nativeEvent as SubmitEvent).submitter
        void form.handleSubmit({ publish: submitter?.getAttribute("value") === "publish" })
      }}
      className="flex flex-col gap-4"
    >
      {children(form)}
    </form>
  )
}

/** What a Post says, and who it is from and to. Every edit is also kept for after a reload. */
export function PostFields({
  form,
  options,
  identityFixed,
  unsaved,
  failure
}: {
  form: ReturnType<typeof usePostForm>
  options: PostComposeOptions
  identityFixed: boolean
  unsaved: ReturnType<typeof useUnsavedPost>
  failure: PostFormFailure | null
}) {
  const t = useTranslations("Posts")

  return (
    <Card size="sm">
      <CardContent>
        <FieldGroup className="gap-4">
          <form.Subscribe
            selector={({ values }) =>
              [
                values.publisherGroupId,
                values.audienceAll,
                values.aimAtActive,
                values.includeFormer,
                values.targets
              ] as const
            }
          >
            {([publisherGroupId, audienceAll, aimAtActive, includeFormer, targets]) => (
              <PostAddressFields
                value={{ publisherGroupId, audienceAll, aimAtActive, includeFormer, targets }}
                options={options}
                identityFixed={identityFixed}
                onChange={(address) => {
                  form.setFieldValue("publisherGroupId", address.publisherGroupId)
                  form.setFieldValue("audienceAll", address.audienceAll)
                  form.setFieldValue("aimAtActive", address.aimAtActive)
                  form.setFieldValue("includeFormer", address.includeFormer)
                  form.setFieldValue("targets", address.targets)
                  unsaved.changeAddress(address)
                }}
                targetErrors={failure?.details.targetErrors}
                audienceInvalid={failure?.details.audienceRequired === true}
              />
            )}
          </form.Subscribe>
          <form.AppField name="title" listeners={{ onChange: ({ value }) => unsaved.changeTitle(value) }}>
            {(field) => (
              <field.InputField label={t("titleLabel")} type="text" maxLength={POST_TITLE_MAX_LENGTH} required />
            )}
          </form.AppField>
          <form.Field name="body">
            {(field) => (
              <Field className="min-h-48">
                <FieldTitle id={POST_BODY_LABEL_ID}>{t("bodyLabel")}</FieldTitle>
                <RichTextEditor
                  onChange={(body) => {
                    field.handleChange(body)
                    unsaved.changeBody(body)
                  }}
                  schema={postDocument}
                  name="body"
                  defaultValue={field.state.value}
                  labelledBy={POST_BODY_LABEL_ID}
                  placeholder={t("bodyPlaceholder")}
                />
              </Field>
            )}
          </form.Field>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}
