import { useRef, useState } from "react"

/**
 * Keys that stay with their rows, so React moves a row's controls, and the focus in them, with
 * it when rows are reordered. Each change to the rows goes through here as well as the form.
 */
export function useRowKeys(count: number) {
  const next = useRef(count)
  const [keys, setKeys] = useState(() => Array.from({ length: count }, (_, index) => `r${index}`))
  return {
    keys,
    add: () => setKeys((current) => [...current, `r${next.current++}`]),
    remove: (index: number) => setKeys((current) => current.filter((_, at) => at !== index)),
    move: (index: number, by: -1 | 1) =>
      setKeys((current) => {
        const moved = [...current]
        const [key] = moved.splice(index, 1)
        if (key) moved.splice(index + by, 0, key)
        return moved
      })
  }
}
