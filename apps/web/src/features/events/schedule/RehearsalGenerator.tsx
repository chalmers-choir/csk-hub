import { Plus } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { useId, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { springs } from "@/shared/ui/motion"
import type { GeneratorProps } from "./SeriesFields"
import { SeriesForm } from "./SeriesForm"

export function RehearsalGenerator(props: GeneratorProps) {
  const t = useTranslations("Events.schedule.generator")
  const ui = useTranslations("Ui")
  const [open, setOpen] = useState(false)
  const formId = useId()

  return (
    <>
      <div className="flex flex-col">
        <div>
          <Button
            type="button"
            variant={open ? "outline" : "default"}
            aria-expanded={open}
            aria-controls={formId}
            onClick={() => setOpen(!open)}
          >
            <motion.span
              aria-hidden="true"
              className="flex"
              animate={{ rotate: open ? 135 : 0 }}
              transition={springs.settle}
            >
              <Plus />
            </motion.span>
            {open ? ui("close") : t("heading")}
          </Button>
        </div>
        <AnimatePresence initial={false}>
          {open ? (
            <motion.div
              id={formId}
              key="form"
              // Only horizontal offsets out here: every vertical space lives inside the animated height, so it closes to exactly 0.
              className="-mx-3 overflow-hidden"
              initial={{ height: 0, opacity: 0, filter: "blur(4px)" }}
              animate={{ height: "auto", opacity: 1, filter: "blur(0px)" }}
              exit={{ height: 0, opacity: 0, filter: "blur(4px)" }}
              transition={springs.unfold}
            >
              {/* The padding replaces the gap under the button and leaves room for the Card's ring and shadow. */}
              <div className="p-3">
                <SeriesForm {...props} onCreated={() => setOpen(false)} />
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </>
  )
}
