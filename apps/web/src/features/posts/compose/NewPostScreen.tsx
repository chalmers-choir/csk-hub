import { activeContentLocale } from "@/core/i18n/locale-cookie"
import { ACTIVE_ONLY, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { useSuspenseQuery } from "@tanstack/react-query"
import { linkOptions, useNavigate } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { Dialog } from "@/shared/ui/base/dialog"
import { IdentityChoiceContent } from "@/shared/ui/CreateAsDialog"
import { createPostMutation } from "./save-post"
import { composeOptionsQuery } from "../queries"
import { PostForm } from "./PostForm"
import { PostFormSkeleton } from "./PostFormSkeleton"
import { useComposeOptions, usePublisherChoices } from "./post-address"

function ComposeHeader() {
  const t = useTranslations("Posts")
  return <h1 className="font-heading text-2xl font-semibold">{t("writePost")}</h1>
}

export function NewPostScreen({ publisher }: { publisher?: string }) {
  const { data } = useSuspenseQuery(composeOptionsQuery)
  const options = useComposeOptions()(data)
  const navigate = useNavigate()
  const t = useTranslations("Posts")
  const choices = usePublisherChoices()(options)
  const chosen = choices.find(({ id }) => id === publisher) ?? (choices.length === 1 ? choices[0] : undefined)
  return (
    <ContentPage>
      <ComposeHeader />
      {chosen ? (
        <PostForm
          key={chosen.id}
          initial={{
            title: "",
            body: undefined,
            originalLocale: activeContentLocale(),
            translations: [],
            publisherGroupId: chosen.id === "personal" ? null : chosen.id,
            audienceAll: false,
            audienceMembership: ACTIVE_ONLY,
            visibility: NOBODY_ELSE,
            targets: []
          }}
          options={options}
          mutation={createPostMutation}
          // A publish opens the Post, and a new draft its editor.
          onSaved={({ id }, publish) =>
            navigate({ to: publish ? "/news/$postId" : "/news/$postId/edit", params: { postId: id } })
          }
          stage="draft"
          unsaved={{ slot: `new.${chosen.id}`, version: "new" }}
          cancel={linkOptions({ to: "/news" })}
        />
      ) : (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) void navigate({ to: "/news", replace: true })
          }}
        >
          <IdentityChoiceContent
            title={t("publisherLabel")}
            description={t("choosePublisher")}
            hideDescription
            choices={choices}
            onChoose={(id) => void navigate({ to: "/news/new", search: { publisher: id }, replace: true })}
          />
        </Dialog>
      )}
    </ContentPage>
  )
}

export function NewPostScreenSkeleton() {
  return (
    <ContentPage busy>
      <ComposeHeader />
      <PostFormSkeleton />
    </ContentPage>
  )
}
