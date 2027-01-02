const interval = 45_000
const idleAfter = 5 * 60_000

export function presenceHeartbeat(send: () => void) {
  let lastInput = 0
  let lastSent = -Infinity
  return (visible: boolean, input: boolean, now: number) => {
    if (!visible) return
    if (input) lastInput = now
    if (now - lastInput >= idleAfter || now - lastSent < interval) return
    lastSent = now
    send()
  }
}
