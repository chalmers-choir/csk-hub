import { validationMessageIds } from "@csk-hub/shared/shared/schemas"
import { PencilIcon } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { useId, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useValidationMessage } from "@/core/i18n/ValidationErrors"
import { AssociationStatusBadge } from "@/features/members/association-status"
import { buttonVariants } from "@/shared/ui/base/button"
import { Dialog, DialogContent, DialogTrigger } from "@/shared/ui/base/dialog"
import { Field, FieldError } from "@/shared/ui/base/field"
import { blurIn, springs } from "@/shared/ui/motion"
import { cn } from "@/shared/utils"
import { PostAudience } from "../PostAudience"
import { AddressEditor } from "./AddressEditor"
import {
  type AddressOptions,
  isIncomplete,
  lostPublisher,
  type PostAddress,
  type PostComposeOptions
} from "./post-address"

const SUMMARY_TARGETS = 3

/**
 * Who a Post is from and to, as a summary that opens a dialog to change them. The dialog edits
 * a copy that applies on Done, through `onChange`.
 */
export function PostAddressFields({
  value: address,
  onChange,
  ...props
}: AddressOptions & {
  value: PostAddress
  onChange: (address: PostAddress) => void
}) {
  const common = useTranslations("Common")
  const errorId = useId()
  const [open, setOpen] = useState(false)
  const error = useAddressError(address, props)

  return (
    <Field data-invalid={Boolean(error)}>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger
          type="button"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={cn(
            buttonVariants({ variant: "outline" }),
            "h-auto w-full items-start justify-between gap-3 rounded-xl p-3 text-left text-sm font-normal whitespace-normal"
          )}
        >
          <AddressSummary address={address} options={props.options} />
          <span className="flex items-center gap-1.5 font-medium">
            <PencilIcon aria-hidden="true" />
            {common("edit")}
          </span>
        </DialogTrigger>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
          <AddressEditor
            {...props}
            initial={address}
            onDone={(next) => {
              onChange(next)
              setOpen(false)
            }}
          />
        </DialogContent>
      </Dialog>
      <FieldError id={errorId}>{error}</FieldError>
    </Field>
  )
}

/** The first thing that must change in the address before the Post can be saved. */
function useAddressError(address: PostAddress, props: AddressOptions) {
  const t = useTranslations("Posts")
  const formatValidation = useValidationMessage()

  const lost = lostPublisher(address.publisherGroupId, props)
  if (lost) return t("publisherNoLongerAvailable", { name: lost.name })

  const hasIncompleteTarget = props.targetErrors?.some((index) => isIncomplete(address.targets[index]))
  if (hasIncompleteTarget) return formatValidation({ message: validationMessageIds.audienceTargetIncomplete })

  const hasAudience = address.audienceAll || address.targets.length > 0
  if (props.audienceInvalid && !hasAudience) return formatValidation({ message: validationMessageIds.audienceRequired })

  return undefined
}

function AddressSummary({ address, options }: { address: PostAddress; options: PostComposeOptions }) {
  const t = useTranslations("Posts")
  const groupName = (id: string) => options.groups.find((group) => group.id === id)?.name
  const targets = address.targets
    .filter((target) => !isIncomplete(target))
    .map(({ groupId, voiceFamily, voiceCapability }) => ({
      groupName: groupId === null ? null : (groupName(groupId) ?? ""),
      voiceFamily,
      voiceCapability
    }))
  const hiddenTargets = targets.length - SUMMARY_TARGETS

  return (
    // Blurs the new summary in as the dialog closes on Done.
    <AnimatePresence initial={false} mode="wait">
      <motion.span
        key={JSON.stringify(address)}
        {...blurIn}
        transition={springs.morph}
        className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1"
      >
        <span className="text-muted-foreground">{t("publisherLabel")}</span>
        <span className="font-medium">{groupName(address.publisherGroupId ?? "") ?? t("personalPublisher")}</span>
        <span className="text-muted-foreground">{t("audienceLabel")}</span>
        {address.audienceAll || targets.length ? (
          <span className="flex flex-wrap items-center gap-1.5">
            <PostAudience {...address} targets={targets.slice(0, SUMMARY_TARGETS)} showVisibility />
            {address.includeFormer ? <AssociationStatusBadge status="former" /> : null}
            {hiddenTargets > 0 ? (
              <span className="text-muted-foreground">{t("moreTargets", { count: hiddenTargets })}</span>
            ) : null}
          </span>
        ) : (
          <span className="font-medium">{t("chooseAudience")}</span>
        )}
      </motion.span>
    </AnimatePresence>
  )
}
