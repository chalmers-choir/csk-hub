import { isPrivateAudience } from "@csk-hub/shared/core/org-structure"
import { validationMessageIds } from "@csk-hub/shared/shared/schemas"
import { PencilIcon } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { useId, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useValidationMessage } from "@/core/i18n/ValidationErrors"
import {
  AudienceMembership,
  audienceMembershipOf,
  PrivateAudience,
  VisibilityPreferences,
  visibilityOf,
  wholeChoirs
} from "@/features/org-structure/audience-editor"
import { usePastGroupsLabel } from "@/features/org-structure/group-label"
import { buttonVariants } from "@/shared/ui/base/button"
import { Dialog, DialogContent, DialogTrigger } from "@/shared/ui/base/dialog"
import { Field, FieldError, FieldLabel } from "@/shared/ui/base/field"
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

/** The publisher was chosen before writing. Audience and extra readers are edited separately. */
export function PostAddressFields({
  value: address,
  onChange,
  ...props
}: AddressOptions & {
  value: PostAddress
  onChange: (address: PostAddress) => void
}) {
  const common = useTranslations("Common")
  const t = useTranslations("Posts")
  const buttonId = useId()
  const publisher = props.options.groups.find(({ id }) => id === address.publisherGroupId)
  const lost = lostPublisher(address.publisherGroupId, props)
  const errorId = useId()
  const [open, setOpen] = useState(false)
  const error = useAddressError(address, props)
  const hasTargets = address.targets.length > 0

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <dl className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted-foreground">{t("publisherLabel")}</dt>
          <dd className="font-medium">{publisher?.name ?? t("personalPublisher")}</dd>
        </dl>
        {isPrivateAudience(address.targets, props.options.groups) ? (
          <PrivateAudience kind="post" />
        ) : (
          <VisibilityPreferences
            kind="post"
            inAudience={{
              scopes: hasTargets
                ? wholeChoirs(address.targets, props.options.groups)
                : address.audienceAll
                  ? ["CSK"]
                  : [],
              membership: audienceMembershipOf({ ...address, hasTargets })
            }}
            value={address.visibility ?? visibilityOf(address.audienceAll && hasTargets, address.includeFormer)}
            onChange={(visibility) =>
              onChange({
                ...address,
                visibility,
                // The choice replaces "everyone may read it". Without targets, both settings describe the audience itself.
                ...(hasTargets ? { audienceAll: false, includeFormer: false } : {})
              })
            }
          />
        )}
        <FieldError>{lost ? t("publisherNoLongerAvailable", { name: lost.name }) : undefined}</FieldError>
      </div>
      <Field data-invalid={Boolean(error)}>
        <FieldLabel htmlFor={buttonId}>{t("audienceLabel")}</FieldLabel>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger
            id={buttonId}
            type="button"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className={cn(
              buttonVariants({ variant: "outline" }),
              "h-auto w-full items-center justify-between gap-3 rounded-xl p-3 text-left text-sm font-normal whitespace-normal"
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
    </>
  )
}

/** The first thing that must change in the address before the Post can be saved. */
function useAddressError(address: PostAddress, props: AddressOptions) {
  const formatValidation = useValidationMessage()

  const hasIncompleteTarget = props.targetErrors?.some((index) => isIncomplete(address.targets[index]))
  if (hasIncompleteTarget) return formatValidation({ message: validationMessageIds.audienceTargetIncomplete })

  const hasAudience = address.audienceAll || address.targets.length > 0
  if (props.audienceInvalid && !hasAudience) return formatValidation({ message: validationMessageIds.audienceRequired })

  return undefined
}

function AddressSummary({ address, options }: { address: PostAddress; options: PostComposeOptions }) {
  const t = useTranslations("Posts")
  const pastGroupsLabel = usePastGroupsLabel()
  const groupName = (id: string) => options.groups.find((group) => group.id === id)?.name
  const targets = address.targets
    .filter((target) => !isIncomplete(target))
    .map(({ groupId, voiceFamily, voiceCapability, pastGroupType, includesSitting }) => ({
      groupName: pastGroupType
        ? pastGroupsLabel(pastGroupType, includesSitting)
        : groupId && (groupName(groupId) ?? ""),
      voiceFamily,
      voiceCapability
    }))
  const hiddenTargets = targets.length - SUMMARY_TARGETS

  return (
    // Blurs the new summary in as the dialog closes on Done.
    <AnimatePresence initial={false} mode="wait">
      <motion.span key={JSON.stringify(address)} {...blurIn} transition={springs.morph} className="min-w-0">
        {address.audienceAll || targets.length ? (
          <span className="flex flex-wrap items-center gap-1.5">
            <PostAudience audienceAll={address.audienceAll} targets={targets.slice(0, SUMMARY_TARGETS)} />
            {hiddenTargets > 0 ? (
              <span className="text-muted-foreground">{t("moreTargets", { count: hiddenTargets })}</span>
            ) : null}
            <AudienceMembership value={address.audienceMembership} />
          </span>
        ) : (
          <span className="font-medium">{t("chooseAudience")}</span>
        )}
      </motion.span>
    </AnimatePresence>
  )
}
