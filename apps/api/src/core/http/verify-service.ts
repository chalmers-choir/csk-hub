import { applicationApi } from "@chalmers-choir/api"
import { fetchWithRequestId } from "@chalmers-choir/logging"
import type { ApplicationRuntime } from "@chalmers-choir/runtime"

/** Returns the calling Service Client, or throws the shared package's `TokenVerificationError`. */
export type VerifyService = (scope: string, authorization: string | null) => Promise<{ clientId: string }>

/** Only a deployed Hub issues the tokens its sibling applications call it with. */
export function createServiceVerification(runtime: ApplicationRuntime): VerifyService | undefined {
  if (runtime.mode !== "deployed") return
  const api = applicationApi(runtime)
  // A verifier caches Hub's signing keys, so each scope keeps its own.
  const verifiers = new Map<string, ReturnType<typeof api.verifier>>()
  return (scope, authorization) => {
    const verify = verifiers.get(scope) ?? api.verifier(scope, { fetch: fetchWithRequestId })
    verifiers.set(scope, verify)
    return verify(authorization)
  }
}
