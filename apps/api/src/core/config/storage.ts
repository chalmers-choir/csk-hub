import type { ApplicationRuntime } from "@chalmers-choir/runtime"
import { applicationStorage } from "@chalmers-choir/storage"

export function createStorage(runtime: ApplicationRuntime, settings = process.env) {
  return applicationStorage("csk-hub", settings, { local: "required", runtime })
}
