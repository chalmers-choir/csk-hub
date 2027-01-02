import { expect, mock, test } from "bun:test"
import { presenceHeartbeat } from "./presence"

test("heartbeats stop for hidden and idle tabs and resume on input without flooding", () => {
  const send = mock(() => {})
  const check = presenceHeartbeat(send)
  check(false, true, 0)
  expect(send).not.toHaveBeenCalled()
  check(true, true, 0)
  check(true, true, 100)
  check(false, false, 45_000)
  expect(send).toHaveBeenCalledTimes(1)
  check(true, false, 90_000)
  check(true, false, 300_100)
  expect(send).toHaveBeenCalledTimes(2)
  check(true, true, 310_000)
  expect(send).toHaveBeenCalledTimes(3)
})
