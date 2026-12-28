import { app } from "@csk-hub/shared/core/config/app"
import { Link } from "@tanstack/react-router"
import { NewspaperIcon, XIcon } from "lucide-react"
import { useState } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { BackToHome } from "@/core/navigation/BackToHome"
import { Button } from "@/shared/ui/base/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { type Release, useReleases } from "./releases"

export function ReleaseNotes({ release }: { release: Release }) {
  return (
    <div className="grid gap-4 leading-relaxed">
      {release.changes.map((note) => (
        <div key={note.title}>
          <h3 className="font-medium">{note.title}</h3>
          <p className="text-muted-foreground">{note.description}</p>
        </div>
      ))}
    </div>
  )
}

function ReleaseHeading({ release }: { release: Release }) {
  const t = useTranslations("WhatsNew")
  const format = useFormatter()
  const date = format.dateTime(new Date(`${release.date}T12:00:00Z`), { dateStyle: "long" })

  return <>{t("release", { version: release.version, date })}</>
}

export function ChangelogScreen() {
  const { history } = useReleases()
  const t = useTranslations("WhatsNew")
  return (
    <main className="mx-auto w-full max-w-2xl space-y-8 p-6">
      <BackToHome />
      <h1 className="text-2xl font-semibold">{t("history")}</h1>
      {history.map((release) => (
        <article key={release.version} className="space-y-4">
          <h2 className="text-lg font-medium">
            <ReleaseHeading release={release} />
          </h2>
          <ReleaseNotes release={release} />
        </article>
      ))}
    </main>
  )
}

export function useWhatsNew() {
  const { current: latest } = useReleases()
  const t = useTranslations("WhatsNew")
  const storageKey = `csk-hub:whats-new:${latest?.version}`
  const [dismissed, setDismissed] = useState("")
  const [open, setOpen] = useState(false)
  const history = (
    <Link to="/changelog" className="underline underline-offset-4">
      {t("history")}
    </Link>
  )
  if (!latest) return { link: history, banner: null, dialog: null }
  let seen = dismissed === storageKey
  try {
    seen ||= localStorage.getItem(storageKey) === "seen"
  } catch {}
  function dismiss() {
    setDismissed(storageKey)
    try {
      localStorage.setItem(storageKey, "seen")
    } catch {}
  }
  function show() {
    dismiss()
    setOpen(true)
  }

  const link = (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={show}
      className="inline-flex items-center gap-1.5 underline underline-offset-4"
    >
      <NewspaperIcon aria-hidden="true" className="size-4" />
      {t("open", { version: latest.version })}
    </button>
  )

  const banner = seen ? null : (
    <section aria-label={t("label")} className="relative rounded-2xl border bg-card p-4 pr-12 text-sm">
      <div className="flex items-center gap-2 font-medium">
        <span className="size-2 shrink-0 rounded-full bg-primary">
          <span className="sr-only">{t("unread")}</span>
        </span>
        {link}
      </div>
      <p className="mt-1 text-muted-foreground">{latest.summary}</p>
      <Button
        variant="ghost"
        size="icon-sm"
        className="absolute top-3 right-3"
        aria-label={t("dismiss")}
        onClick={dismiss}
      >
        <XIcon aria-hidden="true" />
      </Button>
    </section>
  )

  const dialog = (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("title", { appName: app.name })}</DialogTitle>
          <DialogDescription>
            <ReleaseHeading release={latest} />
          </DialogDescription>
        </DialogHeader>
        <ReleaseNotes release={latest} />
      </DialogContent>
    </Dialog>
  )

  return { banner, link: history, dialog }
}
