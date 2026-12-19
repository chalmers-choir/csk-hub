import { app } from "@csk-hub/shared/core/config/app"
import { NewspaperIcon, XIcon } from "lucide-react"
import { useState } from "react"
import { useFormatter, useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { type Release, releases } from "./releases"

const [latest, ...previous] = releases
const storageKey = "csk-hub:whats-new"

function readSeen() {
  try {
    return localStorage.getItem(storageKey) === latest.version
  } catch {
    return false
  }
}

export function ReleaseNotes({ release }: { release: Release }) {
  const t = useTranslations(`WhatsNew.releases.${release.key}`)

  return (
    <div className="grid gap-4 leading-relaxed">
      {release.notes.map((note) => (
        <div key={note}>
          <h3 className="font-medium">{t(`notes.${note}.title`)}</h3>
          <p className="text-muted-foreground">{t(`notes.${note}.body`)}</p>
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

/** Shows the latest release summary until it is read or dismissed, and a link to all release notes. */
export function useWhatsNew() {
  const t = useTranslations("WhatsNew")
  const summary = useTranslations(`WhatsNew.releases.${latest.key}`)
  const [seen, setSeen] = useState(readSeen)
  const [open, setOpen] = useState(false)

  function dismiss() {
    setSeen(true)
    try {
      localStorage.setItem(storageKey, latest.version)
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
      <p className="mt-1 text-muted-foreground">{summary("summary")}</p>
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
        {previous.map((release) => (
          <details key={release.version} className="border-t">
            <summary className="cursor-pointer py-4 font-medium">
              <ReleaseHeading release={release} />
            </summary>
            <ReleaseNotes release={release} />
          </details>
        ))}
      </DialogContent>
    </Dialog>
  )

  return { banner, link: seen ? link : null, dialog }
}
