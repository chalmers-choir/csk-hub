import { LoaderCircle, Plus } from "lucide-react"
import { Fragment, useEffect, useRef, useState } from "react"
import { Button } from "./base/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./base/dialog"
import { toast } from "./base/toast"

type Choice = { id: string; name: string; heading?: string }

type ChoiceCopy = {
  title: string
  description: string
  hideDescription?: boolean
  empty?: string
}

export function IdentityChoiceContent({
  choices,
  onChoose,
  title,
  description,
  hideDescription,
  empty
}: ChoiceCopy & {
  choices: readonly Choice[]
  onChoose: (id: string) => void
}) {
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className={hideDescription ? "sr-only" : undefined}>{description}</DialogDescription>
      </DialogHeader>
      <div className="flex max-h-[60dvh] flex-col gap-2 overflow-y-auto">
        {choices.map(({ id, name, heading }, index) => (
          <Fragment key={id}>
            {heading && heading !== choices[index - 1]?.heading ? (
              <h3 className="mt-3 px-1 text-sm font-medium text-muted-foreground">{heading}</h3>
            ) : null}
            <Button
              variant="outline"
              className="h-auto min-h-10 justify-start whitespace-normal text-left"
              onClick={() => onChoose(id)}
            >
              {name}
            </Button>
          </Fragment>
        ))}
        {choices.length === 0 && empty ? <p className="text-muted-foreground">{empty}</p> : null}
      </div>
    </DialogContent>
  )
}

/** Choose before leaving the list. A sole identity goes straight to its editor. */
export function CreateAsButton({
  label,
  loadChoices,
  loadError,
  onChoose,
  ...copy
}: ChoiceCopy & {
  label: string
  loadChoices: () => Promise<Choice[]>
  loadError: { title: string; description: string }
  onChoose: (id: string) => void
}) {
  const [choices, setChoices] = useState<Choice[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  async function start() {
    setLoading(true)
    try {
      const available = await loadChoices()
      if (!mounted.current) return
      if (available.length === 1) onChoose(available[0].id)
      else {
        setChoices(available)
        setOpen(true)
      }
    } catch {
      if (mounted.current) toast.add({ type: "error", ...loadError })
    } finally {
      if (mounted.current) setLoading(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(open) => {
        if (!open) setOpen(false)
        else if (!loading) void start()
      }}
    >
      <DialogTrigger
        render={<Button size="icon-sm" aria-label={label} title={label} disabled={loading} aria-busy={loading} />}
      >
        {loading ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
      </DialogTrigger>
      <IdentityChoiceContent
        {...copy}
        choices={choices}
        onChoose={(id) => {
          setOpen(false)
          onChoose(id)
        }}
      />
    </Dialog>
  )
}
