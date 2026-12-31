import { Checkbox } from "@/shared/ui/base/checkbox"
import { Field, FieldLabel } from "@/shared/ui/base/field"

export function ScopeOption({
  id,
  label,
  description,
  code,
  checked,
  onChange
}: {
  id: string
  label: string
  description?: string
  code: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <Field orientation="horizontal">
      <Checkbox id={id} checked={checked} onCheckedChange={onChange} />
      <FieldLabel htmlFor={id}>
        <span>
          {label} <code className="text-xs text-muted-foreground">{code}</code>
        </span>
        {description ? <span className="block text-xs text-muted-foreground">{description}</span> : null}
      </FieldLabel>
    </Field>
  )
}

export function toggle<T extends string>(list: readonly T[], value: T, on: boolean): T[] {
  const others = list.filter((item) => item !== value)
  return on ? [...others, value] : others
}
