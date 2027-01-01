import { useDebouncedValue } from "@tanstack/react-pacer/debouncer"
import { useQuery } from "@tanstack/react-query"
import { LoaderCircle } from "lucide-react"
import { useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { AssociationStatusBadge } from "@/features/members/association-status"
import { Button } from "@/shared/ui/base/button"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList
} from "@/shared/ui/base/combobox"
import { recipientSearchQuery } from "../queries"

type Member = { id: string; name: string; username: string | null }

export function MemberCombobox({
  onSelect,
  excludedIds = [],
  disabled = false
}: {
  onSelect: (member: Member) => void
  excludedIds?: string[]
  disabled?: boolean
}) {
  const t = useTranslations("Messages")
  const [value, setValue] = useState("")
  const query = value.trim()
  const [settledQuery] = useDebouncedValue(query, { wait: 250 })
  const isSettled = query !== "" && query === settledQuery
  const search = useQuery({ ...recipientSearchQuery(query), enabled: isSettled, retry: false })
  const isSearching = !isSettled || search.isFetching || search.isPending
  // An earlier answer may be out of date, so offer nobody until the new one is there.
  const found = isSearching || search.isError ? [] : search.data
  const members = found.filter((member) => !excludedIds.includes(member.id))

  return (
    <Combobox
      items={members}
      inputValue={value}
      disabled={disabled}
      itemToStringLabel={(member: Member | null) => (member ? `${member.name} ${member.username ?? ""}` : "")}
      value={null}
      onValueChange={(member) => {
        const selected = member as Member | null
        if (selected) {
          onSelect(selected)
          setValue("")
        }
      }}
      onInputValueChange={setValue}
    >
      <ComboboxInput
        className="w-full"
        placeholder={t("searchPlaceholder")}
        aria-label={t("searchLabel")}
        showTrigger={false}
      />
      <ComboboxContent>
        <ComboboxList>
          <ComboboxEmpty>
            {query === "" ? (
              t("typeToSearch")
            ) : isSearching ? (
              <LoaderCircle className="size-4 animate-spin" aria-label={t("searching")} />
            ) : search.isError ? (
              <div className="flex flex-col items-center gap-2">
                <span role="alert">{t("searchFailed")}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => void search.refetch()}
                >
                  {t("retrySearch")}
                </Button>
              </div>
            ) : (
              t("noMembers")
            )}
          </ComboboxEmpty>
          {members.map((member) => (
            <ComboboxItem key={member.id} value={member}>
              <span>{member.name}</span>
              {member.username ? (
                <span className="text-muted-foreground">{t("usernameHandle", { username: member.username })}</span>
              ) : null}
              {member.associationStatus === "former" ? <AssociationStatusBadge status="former" /> : null}
            </ComboboxItem>
          ))}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
