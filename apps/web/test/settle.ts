import { act } from "react"

/** Runs `change`, then waits for the reads and commands it starts: TanStack Query reports results on a timer. */
export async function settle(change: () => unknown): Promise<void> {
  await act(async () => void change())
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 5)))
}
