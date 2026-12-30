import { createServiceVerifier } from "@chalmers-choir/api"
import { fetchWithRequestId } from "@chalmers-choir/logging"
import type { CheckRunner } from "@chalmers-choir/maintenance/checks"
import { createRemoteCommands } from "@chalmers-choir/maintenance/commands"
import type { DiagnosticEnvironment } from "@chalmers-choir/maintenance/diagnostics"
import type { ApplicationRuntime } from "@chalmers-choir/runtime"
import { logger } from "@/core/logging"
import type { ManagedStorage } from "@/core/storage"
import { storageDiagnostics } from "./storage-diagnostics"

export const storageCleanupCommand = "storage-cleanup"
export const storageCleanupScope = "api:csk-hub.maintenance.storage-cleanup.run"

export type OpsReceiver = {
  runtime: { appId: "csk-hub"; environment: DiagnosticEnvironment; version: string }
  verify: ReturnType<typeof createServiceVerifier>
  verifyStorageCleanup: ReturnType<typeof createServiceVerifier>
  maintenance: ReturnType<typeof createRemoteCommands>
  checks: CheckRunner
  diagnostics: ReturnType<typeof storageDiagnostics>
}

type VerifierFetch = NonNullable<Parameters<typeof createServiceVerifier>[1]>["fetch"]

export function createOpsReceiver(
  runtime: ApplicationRuntime,
  checks: CheckRunner,
  storage: Pick<ManagedStorage, "diagnostics" | "cleanup">,
  fetch: VerifierFetch = fetchWithRequestId
): OpsReceiver | undefined {
  if (runtime.appId !== "csk-hub" || runtime.mode !== "deployed") return

  // Hub receives the same scoped machine tokens as the other apps, verified against its own public issuer.
  const verifier = (scope: string) =>
    createServiceVerifier({ issuer: `${runtime.origin}/api/auth`, resource: runtime.origin, scope }, { fetch })
  const actual = { appId: runtime.appId, environment: runtime.environment, version: runtime.version }
  const maintenance = createRemoteCommands(
    actual,
    [
      {
        id: storageCleanupCommand,
        group: "Storage",
        label: "Clean up managed files",
        effect: "write",
        change: "Delete managed files eligible for cleanup and retain failed deletes for retry.",
        destructive: true,
        environments: ["development", "staging", "production"],
        parameters: [],
        metricKeys: ["deleted", "failed"],
        async run() {
          const { deleted, failed } = await storage.cleanup()
          return {
            outcome: failed ? (deleted ? "partial" : "failed") : "succeeded",
            values: { deleted, failed }
          }
        }
      }
    ],
    { audit: (event) => logger.audit("maintenance.remote", event) }
  )
  return {
    runtime: actual,
    verify: verifier("api:csk-hub.diagnostics.read"),
    verifyStorageCleanup: verifier(storageCleanupScope),
    checks,
    diagnostics: storageDiagnostics(storage),
    maintenance
  }
}
