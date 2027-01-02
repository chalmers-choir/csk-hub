import { isLocale, localeNames, locales, type Locale } from "@csk-hub/shared/core/i18n/locales"
import { POST_TITLE_MAX_LENGTH } from "@csk-hub/shared/features/posts/compose/schemas"
import { postDocument } from "@csk-hub/shared/features/posts/post-document"
import { useState, type ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { RichTextEditor } from "@/features/rich-text"
import { useAppForm } from "@/shared/forms/Form"
import { Button } from "@/shared/ui/base/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/base/select"
import { Field, FieldGroup, FieldTitle } from "@/shared/ui/base/field"
import type { PostFormFailure, PostFormValues } from "./save-post"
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
  return (
    <FieldGroup className="gap-4">
      <form.Subscribe
        selector={({ values }) =>
          [
            values.publisherGroupId,
            values.visibility,
            values.audienceAll,
            values.audienceMembership,
            values.targets
          ] as const
        }
      >
        {([publisherGroupId, visibility, audienceAll, audienceMembership, targets]) => (
          <PostAddressFields
            value={{ publisherGroupId, visibility, audienceAll, audienceMembership, targets }}
            options={options}
            identityFixed={identityFixed}
            onChange={(address) => {
              form.setFieldValue("visibility", address.visibility)
              form.setFieldValue("audienceAll", address.audienceAll)
              form.setFieldValue("audienceMembership", address.audienceMembership)
              form.setFieldValue("targets", address.targets)
              unsaved.changeAddress(address)
            }}
            targetErrors={failure?.details.targetErrors}
            audienceInvalid={failure?.details.audienceRequired === true}
          />
        )}
      </form.Subscribe>
      <PostLanguageFields form={form} unsaved={unsaved} />
    </FieldGroup>
  )
}

function PostLanguageFields({
  form,
  unsaved
}: {
  form: ReturnType<typeof usePostForm>
  unsaved: ReturnType<typeof useUnsavedPost>
}) {
  const t = useTranslations("Posts")
  const [selected, setSelected] = useState<Locale>(form.state.values.originalLocale)

  function changeOriginal(next: string | null) {
    if (!isLocale(next)) return
    const { title, body, translations, originalLocale } = form.state.values
    if (next === originalLocale) return
    const variant = translations.find(({ locale }) => locale === next)
    const original = variant ? { title: variant.title, body: variant.body } : { title, body }
    const others = variant
      ? [...translations.filter(({ locale }) => locale !== next), { locale: originalLocale, title, body }]
      : translations
    form.setFieldValue("originalLocale", next)
    form.setFieldValue("title", original.title)
    form.setFieldValue("body", original.body)
    form.setFieldValue("translations", others)
    unsaved.changeLanguages(next, others, original)
    setSelected(next)
  }

  function add(locale: Locale) {
    const { translations, originalLocale } = form.state.values
    const others = [...translations, { locale, title: "", body: undefined }]
    form.setFieldValue("translations", others)
    unsaved.changeLanguages(originalLocale, others)
    setSelected(locale)
  }

  function remove(locale: Locale) {
    const { translations, originalLocale } = form.state.values
    const others = translations.filter((variant) => variant.locale !== locale)
    form.setFieldValue("translations", others)
    unsaved.changeLanguages(originalLocale, others)
    setSelected(originalLocale)
  }

  return (
    <form.Subscribe
      selector={({ values }) => ({
        originalLocale: values.originalLocale,
        translations: values.translations.map(({ locale }) => locale).join(",")
      })}
    >
      {({ originalLocale, translations: translationLocales }) => {
        const translations = translationLocales.split(",").filter(isLocale)
        const current = selected === originalLocale || translations.includes(selected) ? selected : originalLocale
        const index = translations.indexOf(current)
        const available = locales.filter((locale) => locale !== originalLocale && !translations.includes(locale))
        return (
          <>
            <Field>
              <FieldTitle>{t("originalLanguage")}</FieldTitle>
              <Select value={originalLocale} onValueChange={changeOriginal}>
                <SelectTrigger aria-label={t("originalLanguage")}>
                  <SelectValue>{localeNames[originalLocale]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {locales.map((locale) => (
                    <SelectItem key={locale} value={locale}>
                      {localeNames[locale]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <div className="flex flex-wrap items-center gap-2" aria-label={t("translations")}>
              {[originalLocale, ...translations].map((locale) => (
                <Button
                  type="button"
                  key={locale}
                  size="sm"
                  variant={current === locale ? "default" : "outline"}
                  aria-pressed={current === locale}
                  onClick={() => setSelected(locale)}
                >
                  {localeNames[locale]}
                </Button>
              ))}
              {available.map((locale) => (
                <Button type="button" key={locale} size="sm" variant="ghost" onClick={() => add(locale)}>
                  {t("addTranslation", { language: localeNames[locale] })}
                </Button>
              ))}
              {index >= 0 ? (
                <Button type="button" size="sm" variant="ghost" onClick={() => remove(current)}>
                  {t("removeTranslation")}
                </Button>
              ) : null}
            </div>
            {index < 0 ? (
              <div key={current} lang={current} className="flex flex-col gap-4">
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
              </div>
            ) : (
              <div key={current} lang={current} className="flex flex-col gap-4">
                <form.AppField
                  name={`translations[${index}].title`}
                  listeners={{
                    onChange: () => unsaved.changeLanguages(originalLocale, form.state.values.translations)
                  }}
                >
                  {(field) => (
                    <field.InputField label={t("titleLabel")} type="text" maxLength={POST_TITLE_MAX_LENGTH} required />
                  )}
                </form.AppField>
                <form.Field name={`translations[${index}].body`}>
                  {(field) => (
                    <Field className="min-h-48">
                      <FieldTitle id={POST_BODY_LABEL_ID}>{t("bodyLabel")}</FieldTitle>
                      <RichTextEditor
                        onChange={(body) => {
                          field.handleChange(body)
                          unsaved.changeLanguages(originalLocale, form.state.values.translations)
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
              </div>
            )}
          </>
        )
      }}
    </form.Subscribe>
  )
}
