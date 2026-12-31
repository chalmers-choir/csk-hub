import { expect, test } from "bun:test"
import { pageDirection } from "./page-movement"

test("opening a page below the one on screen moves forward, and returning moves back", () => {
  expect(pageDirection("/news", "/news/post-1")).toBe("forward")
  expect(pageDirection("/news/post-1", "/news")).toBe("back")
  expect(pageDirection("/events/event-1", "/events/event-1/edit")).toBe("forward")
})

test("Home lies above every page inside a section", () => {
  expect(pageDirection("/", "/news/post-1")).toBe("forward")
  expect(pageDirection("/news/post-1", "/")).toBe("back")
})

test("pages side by side don't move", () => {
  expect(pageDirection("/news", "/events")).toBeNull()
  expect(pageDirection("/", "/news")).toBeNull()
  expect(pageDirection("/news", "/")).toBeNull()
  expect(pageDirection("/news/post-1", "/news/post-2")).toBeNull()
  expect(pageDirection("/news/post-1", "/events")).toBeNull()
  expect(pageDirection("/members", "/members")).toBeNull()
})
