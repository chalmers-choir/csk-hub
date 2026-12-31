import { createFormHook, createFormHookContexts, useSelector } from "@tanstack/react-form"
import { type ComponentProps, type ReactNode, useId } from "react"
import { Field, FieldDescription, FieldLabel } from "@/shared/ui/base/field"
import { Textarea } from "@/shared/ui/base/textarea"
import { DateField, DateTimeField, InputField, SelectField } from "./fields"

export const { fieldContext, formContext, useFieldContext, useFormContext } = createFormHookContexts()

/** A field component's own props; the form field supplies its name, value and change handlers. */
type Bound<Props> = Omit<Props, "name" | "value" | "defaultValue" | "onChange" | "onBlur" | "onValueChange">

/** Shows the form's validation errors once the field has been touched, which submitting does to every field. */
function BoundInputField(props: Bound<Omit<ComponentProps<typeof InputField>, "invalid" | "errors">>) {
  const field = useFieldContext<string>()
  const value = useSelector(field.store, (state) => state.value)
  const isInvalid = useSelector(field.store, ({ meta }) => meta.isTouched && !meta.isValid)
  const errors = useSelector(field.store, (state) => state.meta.errors)
  return (
    <InputField
      {...props}
      invalid={isInvalid}
      errors={isInvalid ? errors : undefined}
      name={field.name}
      value={value}
      onBlur={field.handleBlur}
      onChange={(event) => field.handleChange(event.target.value)}
    />
  )
}

function BoundSelectField(props: Bound<ComponentProps<typeof SelectField>>) {
  const field = useFieldContext<string>()
  const value = useSelector(field.store, (state) => state.value)
  return <SelectField {...props} name={field.name} value={value} onValueChange={field.handleChange} />
}

function BoundDateField(props: Bound<ComponentProps<typeof DateField>>) {
  const field = useFieldContext<string>()
  const value = useSelector(field.store, (state) => state.value)
  return <DateField {...props} name={field.name} value={value} onValueChange={field.handleChange} />
}

function BoundDateTimeField(props: Bound<ComponentProps<typeof DateTimeField>>) {
  const field = useFieldContext<string>()
  const value = useSelector(field.store, (state) => state.value)
  return <DateTimeField {...props} name={field.name} value={value} onValueChange={field.handleChange} />
}

/** A labelled `Textarea`. */
function BoundTextareaField({
  label,
  description,
  ...textareaProps
}: Bound<ComponentProps<typeof Textarea>> & { label: ReactNode; description?: ReactNode }) {
  const field = useFieldContext<string>()
  const value = useSelector(field.store, (state) => state.value)
  const id = useId()
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea
        id={id}
        {...textareaProps}
        name={field.name}
        value={value}
        onBlur={field.handleBlur}
        onChange={(event) => field.handleChange(event.target.value)}
      />
      {description ? <FieldDescription>{description}</FieldDescription> : null}
    </Field>
  )
}

/**
 * TanStack Form with the shared field components bound to it: `<form.AppField name="title">
 * {(field) => <field.InputField label={...} />}</form.AppField>`. A form's values are typed by its
 * `defaultValues`, and `onSubmit` hands them to the feature's mutation.
 */
export const { useAppForm, withForm, withFieldGroup } = createFormHook({
  fieldContext,
  formContext,
  fieldComponents: {
    InputField: BoundInputField,
    SelectField: BoundSelectField,
    DateField: BoundDateField,
    DateTimeField: BoundDateTimeField,
    TextareaField: BoundTextareaField
  },
  formComponents: {}
})

/** A form of `Values` that hands them to `onSubmit`. */
export function useTypedForm<Values>(defaultValues: Values, onSubmit: (values: Values) => void) {
  return useAppForm({ defaultValues, onSubmit: ({ value }) => onSubmit(value) })
}

/** The form a component receives to render fields of `Values` into, as `CommandDialog`'s children do. */
export type AppForm<Values> = ReturnType<typeof useTypedForm<Values>>
