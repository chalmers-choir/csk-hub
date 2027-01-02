import { expect, test } from "bun:test"
import { receiptPositions } from "./receipts"

const messages = [1, 2, 3].map((sequence) => ({ sequence, sentAt: new Date(sequence * 1000) }))

test("each sharing reader appears at their exact loaded position, never at pre-join history", () => {
  const anna = { id: "a", name: "Anna", image: null, lastReadSequence: 2, joinedAt: null }
  const bo = { id: "b", name: "Bo", image: null, lastReadSequence: 3, joinedAt: new Date(3500).toISOString() }
  expect(receiptPositions({ messages, receipts: [anna, bo] })).toEqual(new Map([[2, [anna]]]))
  anna.lastReadSequence = 3
  bo.joinedAt = new Date(2500).toISOString()
  expect(receiptPositions({ messages, receipts: [anna, bo] })).toEqual(new Map([[3, [anna, bo]]]))
  expect(receiptPositions({ messages: messages.slice(0, 2), receipts: [anna, bo] })).toEqual(new Map())
  expect(receiptPositions({ messages, receipts: [] })).toEqual(new Map())
})
