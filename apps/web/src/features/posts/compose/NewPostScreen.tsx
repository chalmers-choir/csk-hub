import { useSuspenseQuery } from "@tanstack/react-query"
import { linkOptions, useNavigate } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { ContentPage } from "@/shared/layouts/content-page"
import { Button } from "@/shared/ui/base/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { createPostMutation } from "../mutations"
import { composeOptionsQuery } from "../queries"
import { PostForm, PostFormSkeleton } from "./PostForm"
import { useComposeOptions } from "./post-address"

function ComposeHeader() {
  const t = useTranslations("Posts")
  return <h1 className="font-heading text-2xl font-semibold">{t("writePost")}</h1>
}

export function NewPostScreen({ publisher }: { publisher?: string }) {
  const { data } = useSuspenseQuery(composeOptionsQuery)
  const options = useComposeOptions()(data)
  const navigate = useNavigate()
  const t = useTranslations("Posts")
  const choices = [{ id: "personal", name: t("personalPublisher") }, ...options.publishers]
  const chosen = choices.find(({ id }) => id === publisher) ?? (choices.length === 1 ? choices[0] : undefined)
  return (
    <ContentPage>
      <PageBreadcrumb />
      <ComposeHeader />
      {chosen ? (
        <PostForm
          initial={{
            title: "",
            body: undefined,
            publisherGroupId: chosen.id === "personal" ? null : chosen.id,
            audienceAll: false,
            targets: []
          }}
          options={options}
          mutation={createPostMutation}
          // A publish opens the Post, and a new draft its editor.
          onSaved={({ id }, publish) =>
            navigate({ to: publish ? "/news/$postId" : "/news/$postId/edit", params: { postId: id } })
          }
          stage="draft"
          unsaved={{ slot: "new", version: "new" }}
          cancel={linkOptions({ to: "/news" })}
        />
      ) : (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) void navigate({ to: "/news", replace: true })
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("publisherLabel")}</DialogTitle>
              <DialogDescription className="sr-only">{t("choosePublisher")}</DialogDescription>
            </DialogHeader>
            <div className="flex max-h-[60dvh] flex-col gap-2 overflow-y-auto">
              {choices.map(({ id, name }) => (
                <Button
                  key={id}
                  variant="outline"
                  className="h-auto min-h-10 justify-start whitespace-normal text-left"
                  onClick={() => void navigate({ to: "/news/new", search: { publisher: id }, replace: true })}
                >
                  {name}
                </Button>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </ContentPage>
  )
}

export function NewPostScreenSkeleton() {
  return (
    <ContentPage busy>
      <PageBreadcrumb />
      <ComposeHeader />
      <PostFormSkeleton />
    </ContentPage>
  )
}
