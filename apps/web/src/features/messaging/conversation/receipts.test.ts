import { expect, test } from "bun:test"
import { latestReceipt } from "./receipts"

const messages = [1, 2, 3].map((sequence) => ({
  sequence,
  sentAt: new Date(sequence * 1000),
  isOwnMessage: sequence !== 2
}))

test("only the latest own Message opened since joining has a receipt", () => {
  const receipts = [
    { name: "Anna", lastReadSequence: 2, joinedAt: null },
    { name: "Bo", lastReadSequence: 3, joinedAt: new Date(3500).toISOString() }
  ]
  expect(latestReceipt({ messages, receipts })).toEqual({ sequence: 1, names: ["Anna"] })
  receipts[0].lastReadSequence = 3
  expect(latestReceipt({ messages, receipts })).toEqual({ sequence: 3, names: ["Anna"] })
  receipts[1].joinedAt = new Date(2500).toISOString()
  expect(latestReceipt({ messages, receipts })).toEqual({ sequence: 3, names: ["Anna", "Bo"] })
  expect(latestReceipt({ messages, receipts: [] })).toBeUndefined()
})
