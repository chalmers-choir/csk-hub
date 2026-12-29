import { createServiceVerifier } from "@chalmers-choir/api"
import { fetchWithRequestId } from "@chalmers-choir/logging"
import type { CheckRunner } from "@chalmers-choir/maintenance/checks"
import type { DiagnosticEnvironment } from "@chalmers-choir/maintenance/diagnostics"
import type { ApplicationRuntime } from "@chalmers-choir/runtime"
import type { ManagedStorage } from "@/core/storage"
import { storageDiagnostics } from "./storage-diagnostics"

export type OpsReceiver = {
  runtime: { appId: "csk-hub"; environment: DiagnosticEnvironment; version: string }
  verify: ReturnType<typeof createServiceVerifier>
  checks: CheckRunner
  diagnostics: ReturnType<typeof storageDiagnostics>
}

type VerifierFetch = NonNullable<Parameters<typeof createServiceVerifier>[1]>["fetch"]

export function createOpsReceiver(
  runtime: ApplicationRuntime,
  checks: CheckRunner,
  storage: Pick<ManagedStorage, "diagnostics">,
  fetch: VerifierFetch = fetchWithRequestId
): OpsReceiver | undefined {
  if (runtime.appId !== "csk-hub" || runtime.mode !== "deployed") return

  // Hub receives the same scoped machine tokens as the other apps, verified against its own public issuer.
  const verify = createServiceVerifier(
    {
      issuer: `${runtime.origin}/api/auth`,
      resource: runtime.origin,
      scope: "api:csk-hub.diagnostics.read"
    },
    { fetch }
  )
  return {
    runtime: { appId: runtime.appId, environment: runtime.environment, version: runtime.version },
    verify,
    checks,
    diagnostics: storageDiagnostics(storage)
  }
}
