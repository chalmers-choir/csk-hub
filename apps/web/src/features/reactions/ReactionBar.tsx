import { QUICK_REACTIONS, type Reaction } from "@csk-hub/shared/shared/reactions"
import { EllipsisIcon, SmilePlusIcon } from "lucide-react"
import { type ReactNode, type RefObject, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/ui/base/popover"

export function ReactionBar({
  reactions,
  disabled,
  readOnly = false,
  onChange,
  onToggle,
  picker
}: {
  reactions: { emoji: Reaction; count: number; mine: boolean }[]
  disabled: boolean
  readOnly?: boolean
  /** Optional, controlled touch menu anchored to the message itself. */
  picker?: {
    open: boolean
    onOpenChange: (open: boolean) => void
    anchor: RefObject<HTMLDivElement | null>
    actions?: ReactNode
    actionLabel?: string
    showTrigger?: boolean
    triggerClassName?: string
    actionTrigger?: boolean
    /** The menu can't be opened right now. */
    disabled?: boolean
  }
} & (
  | { onChange: (value: Reaction | null) => void; onToggle?: never }
  | { onToggle: (emoji: Reaction, active: boolean) => void; onChange?: never }
)) {
  const t = useTranslations("ReactionBar")
  const [localOpen, setLocalOpen] = useState(false)
  const open = picker?.open ?? localOpen
  const setOpen = picker?.onOpenChange ?? setLocalOpen
  const selected = (emoji: Reaction) => reactions.some((reaction) => reaction.emoji === emoji && reaction.mine)
  const choose = (emoji: Reaction) => {
    setOpen(false)
    if (onToggle) onToggle(emoji, !selected(emoji))
    else onChange(selected(emoji) ? null : emoji)
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      {reactions.map(({ emoji, count, mine }) => (
        <Button
          key={emoji}
          type="button"
          size="sm"
          variant={mine ? "default" : "outline"}
          className="px-2 text-xs tabular-nums"
          aria-pressed={mine}
          disabled={disabled || readOnly}
          onClick={() => choose(emoji)}
        >
          {emoji} {count}
        </Button>
      ))}
      {(!readOnly || picker?.actions) && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger
            aria-label={readOnly || picker?.actionTrigger !== undefined ? picker?.actionLabel : t("react")}
            disabled={picker?.disabled || (disabled && (!picker?.actions || picker.actionTrigger !== undefined))}
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className={
                  picker && !picker.showTrigger
                    ? (picker.triggerClassName ?? "pointer-coarse:sr-only pointer-coarse:focus-visible:not-sr-only")
                    : undefined
                }
              />
            }
          >
            {readOnly || picker?.actionTrigger ? (
              <EllipsisIcon aria-hidden="true" />
            ) : (
              <SmilePlusIcon aria-hidden="true" />
            )}
          </PopoverTrigger>
          <PopoverContent
            anchor={picker?.anchor}
            aria-label={picker?.actionLabel ?? t("react")}
            side={picker?.actions ? "bottom" : "top"}
            className="w-fit gap-1 p-1"
          >
            {!readOnly && (
              <div className="flex flex-row gap-0">
                {QUICK_REACTIONS.map((emoji) => (
                  <Button
                    key={emoji}
                    type="button"
                    size="icon-lg"
                    variant={selected(emoji) ? "secondary" : "ghost"}
                    className="text-xl"
                    aria-pressed={selected(emoji)}
                    disabled={disabled}
                    onClick={() => choose(emoji)}
                  >
                    {emoji}
                  </Button>
                ))}
              </div>
            )}
            {picker?.actions}
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}
