import { type SubmitEvent, useRef } from "react"

/** A form's `onSubmit` that ignores another submit while one is underway, which TanStack Form would run as well. */
export function useSubmitOnce(submit: () => Promise<void>) {
  const isUnderway = useRef(false)

  return async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isUnderway.current) return

    isUnderway.current = true
    await submit().finally(() => {
      isUnderway.current = false
    })
  }
}
